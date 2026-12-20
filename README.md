# Signal — AI Market Monitor

Mobile-first Progressive Web App for market, AI-infrastructure and geopolitical risk intelligence.

## First connected frontend
- Responsive dark mobile interface with Quick Read and Analyst Brief modes.
- Overview, Markets & AI, Geopolitical and Event History desks.
- Reads published events, source articles and severity snapshots from Supabase.
- Anonymous product feedback and installable PWA shell.
- Honest empty states: no fabricated live headlines.

## Deploy
Import this repository into Vercel. Select **Other** as framework preset; leave build command blank and set output directory to `./`.

## Supabase security
The browser uses only the Supabase project URL and publishable key in `config.js`. Never put a service_role key or database password in frontend code. Keep row-level security enabled.

## Not yet implemented
Automated news ingestion, source verification, event clustering, AI assessments, scheduled severity re-evaluation, analyst publishing and monitoring are the next backend milestone. Until those pipelines are deployed and publishing evidence, the app correctly shows an empty feed.

Severity is a structured analytical judgment, not an objective probability or investment advice.
