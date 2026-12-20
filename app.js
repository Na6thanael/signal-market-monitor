import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

const $ = (id) => document.getElementById(id);
const state = { mode: 'simple', tab: 'overview', events: [], articles: [], snapshots: [], connected: false };
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

function escapeHtml(value='') { return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function severityLabel(score) { if (score == null) return 'UNASSESSED'; if (score >= 80) return 'CRITICAL'; if (score >= 60) return 'HIGH'; if (score >= 40) return 'MODERATE'; if (score >= 20) return 'LOW'; return 'MINIMAL'; }
function trendFor(event) {
  const history = state.snapshots.filter(s => s.event_id === event.id).sort((a,b) => new Date(a.assessed_at)-new Date(b.assessed_at));
  if (history.length < 2) return 'Trend not established';
  const delta = Number(history.at(-1).score) - Number(history.at(-2).score);
  return delta >= 5 ? 'Severity increasing' : delta <= -5 ? 'Severity decreasing' : 'Severity unchanged';
}
function renderEvent(event) {
  const score = event.severity_score;
  const articles = state.articles.filter(a => a.event_id === event.id);
  const trend = trendFor(event);
  const detail = state.mode === 'professional' ? (event.assessment_rationale || event.why_it_matters || event.summary || '') : (event.summary || event.why_it_matters || '');
  return `<article class="event-card"><div class="event-top"><span class="tag">${escapeHtml(event.desk)} / ${escapeHtml(event.category)}</span><span class="severity ${score >= 60 ? 'high' : score < 40 ? 'low' : ''}">${score == null ? '—' : score + '/100'} · ${severityLabel(score)}</span></div><h3>${escapeHtml(event.headline)}</h3><p>${escapeHtml(detail || 'An event has been recorded. Further context is being reviewed.')}</p><div class="event-meta"><span>Confidence: ${escapeHtml(event.confidence || 'not assessed')}</span><span class="trend">${escapeHtml(trend)}</span><span>${articles.length} linked source${articles.length===1?'':'s'}</span></div>${state.mode==='professional' && event.assessment_rationale ? `<p style="margin-top:12px;color:#8191a2">Assessment: ${escapeHtml(event.assessment_rationale)}</p>` : ''}</article>`;
}
function empty(message='No published events in this desk yet.') { return `<div class="empty-state compact"><h3>Nothing published yet</h3><p>${escapeHtml(message)}</p></div>`; }
function paint() {
  const active = state.events.filter(e => e.status !== 'resolved');
  $('metric-active').textContent = active.length;
  $('metric-high').textContent = active.filter(e => Number(e.severity_score) >= 60).length;
  $('metric-sources').textContent = state.articles.length;
  $('event-count').textContent = active.length + ' active event' + (active.length===1?'':'s');
  const sorted = [...active].sort((a,b) => (b.severity_score ?? -1) - (a.severity_score ?? -1));
  $('overview-events').innerHTML = sorted.length ? sorted.slice(0,8).map(renderEvent).join('') : empty('The database is connected, but no intelligence events have been published yet. Signal will show sourced developments here once the ingestion pipeline is active.');
  const market = sorted.filter(e => e.desk === 'market' || e.desk === 'news');
  const geo = sorted.filter(e => e.desk === 'geopolitical');
  $('market-events').innerHTML = market.length ? market.map(renderEvent).join('') : empty();
  $('geopolitical-events').innerHTML = geo.length ? geo.map(renderEvent).join('') : empty();
  const withHistory = sorted.filter(e => state.snapshots.some(s => s.event_id === e.id));
  $('history-events').innerHTML = withHistory.length ? withHistory.map(renderEvent).join('') : empty('Severity history will appear once the first event assessments are recorded.');
}
async function loadData() {
  $('connection-label').textContent = 'Connecting';
  document.querySelector('.live-dot').classList.remove('connected');
  try {
    const [events, articles, snapshots] = await Promise.all([
      supabase.from('events').select('*').order('severity_score',{ascending:false,nullsFirst:false}).limit(100),
      supabase.from('source_articles').select('id,event_id,publisher,title,canonical_url,published_at,verification_label,is_primary_source').order('published_at',{ascending:false}).limit(300),
      supabase.from('severity_snapshots').select('id,event_id,score,confidence,rationale,evidence_summary,assessed_at,assessment_method').order('assessed_at',{ascending:false}).limit(500)
    ]);
    const failure = events.error || articles.error || snapshots.error;
    if (failure) throw failure;
    state.events = events.data || []; state.articles = articles.data || []; state.snapshots = snapshots.data || [];
    state.connected = true;
    $('connection-label').textContent = 'Database connected';
    document.querySelector('.live-dot').classList.add('connected');
    $('updated-at').textContent = 'Synced ' + new Date().toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
    paint();
  } catch (error) {
    console.error('Signal data connection:', error);
    state.connected = false;
    $('connection-label').textContent = 'Connection issue';
    $('updated-at').textContent = 'Could not load live data';
    $('overview-events').innerHTML = empty('Signal could not read the database. Check the project URL, publishable key and public read policies in Supabase.');
    $('market-events').innerHTML = empty('Database connection unavailable.');
    $('geopolitical-events').innerHTML = empty('Database connection unavailable.');
    $('history-events').innerHTML = empty('Database connection unavailable.');
    $('metric-active').textContent = '—'; $('metric-high').textContent = '—'; $('metric-sources').textContent = '—';
  }
}
function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  ['overview','market','geopolitical','history'].forEach(name => $(name+'-panel').classList.toggle('hidden',name!==tab));
}
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click',()=>setTab(b.dataset.tab)));
document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click',()=>{
  state.mode=b.dataset.mode;
  document.querySelectorAll('[data-mode]').forEach(x=>x.classList.toggle('active',x===b));
  paint();
}));
$('refresh-btn').addEventListener('click',loadData);
document.querySelectorAll('[data-rating]').forEach(b=>b.addEventListener('click',async()=>{
  const status=$('feedback-status'); status.textContent='Sending…';
  try {
    const {error}=await supabase.from('product_feedback').insert({audience:state.mode,rating:b.dataset.rating});
    if(error) throw error;
    status.textContent='Thanks for the feedback.';
  } catch(e) { console.warn(e); status.textContent='Feedback is temporarily unavailable.'; }
}));
$('year').textContent=new Date().getFullYear();
if ('serviceWorker' in navigator) window.addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(console.warn));
loadData();
