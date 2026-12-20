// Signal ingestion v1: RSS discovery and transparent rules-based triage.
// This does not claim to verify facts or perform AI assessments.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const feeds = [
  { name: "Reuters Business", url: "https://feeds.reuters.com/reuters/businessNews" },
  { name: "Reuters World", url: "https://feeds.reuters.com/Reuters/worldNews", desk: "geopolitical" },
  { name: "CNBC Technology", url: "https://www.cnbc.com/id/100003114/device/rss/rss.html" },
  { name: "The Verge", url: "https://www.theverge.com/rss/index.xml" },
  { name: "Federal Reserve", url: "https://www.federalreserve.gov/feeds/press_all.xml", desk: "market", primary: true },
  { name: "SEC Press Releases", url: "https://www.sec.gov/news/pressreleases.rss", desk: "market", primary: true },
  { name: "EIA Today in Energy", url: "https://www.eia.gov/rss/todayinenergy.xml", desk: "market", primary: true }
];

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-ingest-secret", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const clean = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]*>/g, " ").replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&#\d+;/g," ").replace(/\s+/g," ").trim();
function tag(xml: string, name: string) {
  const re = new RegExp("<(?:[a-zA-Z0-9_-]+:)?"+name+"(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?"+name+"\\s*>","i");
  return clean(xml.match(re)?.[1] || "");
}
function linkOf(item: string) {
  const atom = item.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1];
  return atom || tag(item,"link") || tag(item,"guid");
}
function items(xml: string) { return xml.match(/<(?:item|entry)(?:\s[^>]*)?>[\s\S]*?<\/(?:item|entry)\s*>/gi) || []; }
function deskFor(title: string, description: string, fallback?: string) {
  const t = (title+" "+description).toLowerCase();
  if (/war|military|missile|invasion|ceasefire|sanction|tariff|trade deal|export control|border|shipping|strait|diplomacy|iran|israel|ukraine|russia|china|taiwan|gaza|houthi/.test(t)) return "geopolitical";
  if (/artificial intelligence|\bai\b|chip|semiconductor|data cent|cloud|openai|nvidia|compute|model training|technology/.test(t)) return "market";
  return fallback || "news";
}
function scoreFor(title: string, desc: string) {
  const t=(title+" "+desc).toLowerCase();
  let score=22;
  if (/war|invasion|missile|attack|blockade|default|bankruptcy|emergency/.test(t)) score+=30;
  if (/sanction|tariff|export control|disruption|shortage|strike|outage|escalation/.test(t)) score+=18;
  if (/federal reserve|interest rate|inflation|semiconductor|data center|artificial intelligence|\bai\b/.test(t)) score+=10;
  return Math.min(score,75);
}
function slug(s: string) { return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,90); }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok",{headers:cors});
  if (req.method !== "POST") return new Response(JSON.stringify({error:"POST required"}),{status:405,headers:{...cors,"Content-Type":"application/json"}});
  const secret=Deno.env.get("SIGNAL_INGEST_SECRET");
  if (!secret || req.headers.get("x-ingest-secret") !== secret) return new Response(JSON.stringify({error:"Unauthorized"}),{status:401,headers:{...cors,"Content-Type":"application/json"}});
  const url=Deno.env.get("SUPABASE_URL"), key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return new Response(JSON.stringify({error:"Supabase function environment is incomplete"}),{status:500,headers:{...cors,"Content-Type":"application/json"}});
  const db=createClient(url,key,{auth:{persistSession:false}});
  const run=await db.from("ingestion_runs").insert({status:"running",source_count:feeds.length}).select("id").single();
  if(run.error) return new Response(JSON.stringify({error:run.error.message}),{status:500,headers:{...cors,"Content-Type":"application/json"}});
  let articleCount=0,eventCount=0,errors:string[]=[];
  for(const feed of feeds) {
    try {
      const response=await fetch(feed.url,{headers:{"User-Agent":"SignalMarketMonitor/0.1 (research feed reader)","Accept":"application/rss+xml, application/atom+xml, application/xml, text/xml"},signal:AbortSignal.timeout(12000)});
      if(!response.ok) throw new Error("HTTP "+response.status);
      const xml=await response.text();
      for(const item of items(xml).slice(0,25)) {
        const title=tag(item,"title"), link=linkOf(item), description=tag(item,"description")||tag(item,"summary")||tag(item,"content");
        const date=tag(item,"pubDate")||tag(item,"published")||tag(item,"updated");
        if(!title||!link||!/^https?:\/\//i.test(link)) continue;
        const desk=deskFor(title,description,feed.desk);
        const category=desk==="geopolitical"?"geopolitical development":desk==="market"?"market and technology":"news";
        const eventKey=slug(title)+"-"+slug(new URL(link).hostname);
        const score=scoreFor(title,description);
        const upsert=await db.from("events").upsert({
          event_key:eventKey,headline:title,category,desk,summary:description.slice(0,900)||null,
          why_it_matters:"Initial automated triage from a syndicated feed. Context and materiality require review.",
          status:"active",severity_score:score,confidence:"low",
          assessment_rationale:"Rules-based discovery score only; not an AI assessment or verified severity rating.",
          last_reviewed_at:new Date().toISOString(),updated_at:new Date().toISOString()
        },{onConflict:"event_key"}).select("id").single();
        if(upsert.error) throw new Error("Event upsert: "+upsert.error.message);
        const article=await db.from("source_articles").upsert({
          event_id:upsert.data.id,canonical_url:link,publisher:feed.name,title,
          excerpt:description.slice(0,1200)||null,published_at:date?new Date(date).toISOString():null,
          source_type:feed.primary?"primary":"news",
          verification_label:feed.primary?"attributed":"unverified",is_primary_source:!!feed.primary
        },{onConflict:"canonical_url"});
        if(article.error) throw new Error("Article upsert: "+article.error.message);
        articleCount++;eventCount++;
      }
    } catch(e) { errors.push(feed.name+": "+String(e)); }
  }
  const status=errors.length?(articleCount?"partial":"failed"):"succeeded";
  await db.from("ingestion_runs").update({finished_at:new Date().toISOString(),status,article_count:articleCount,event_count:eventCount,error_summary:errors.slice(0,8).join("\n")||null}).eq("id",run.data.id);
  return new Response(JSON.stringify({status,feeds:feeds.length,articles_discovered:articleCount,events_upserted:eventCount,errors}),{headers:{...cors,"Content-Type":"application/json"}});
});
