# Dorehami Specialist Agent Network

A separate Eve runtime package; it does not alter the NestJS API or Android app.

- 1 central coordinator.
- 10 domain leads.
- 90 nested specialists.
- Exactly 100 specialist agents matching the approved 100-role organization.
- The coordinator delegates to relevant leads; each lead delegates to its nine specialists.

## Runtime
- Eve 1.2.0, Node.js 24+.
- GPT-6.1 Sol for the coordinator; GPT-6 Luna for leads and specialists through Vercel AI Gateway.
- Local: `npm install`, then `npm run dev`.
- Build: `npm run build`.
- On Vercel use OIDC where supported; otherwise set `AI_GATEWAY_API_KEY` as a secret environment variable.

## Boundaries
These are declared Eve agents/subagents, not merely role labels. They execute on demand when delegated; they are not 100 continuously running workers. No external tools, GitHub write permissions, production credentials, deploy permissions, payment permissions, or merge permissions are granted in this first iteration. They can analyze, plan, review and return specialist outputs. Tool access and persistent schedules require separate reviewed integrations.
