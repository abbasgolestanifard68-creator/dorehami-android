# Dorehami — 100-agent hierarchy with real delegation

- Central coordinator: 1 Eve root agent.
- Domain leads: 10 Eve subagents, corresponding to roles 001, 011, 021, 031, 041, 051, 061, 071, 081, and 091.
- Specialists: 90 nested Eve subagents, covering the remaining roles 002–010, 012–020, 022–030, 032–040, 042–050, 052–060, 062–070, 072–080, and 092–100.
- The 10 leads are counted inside the 100; the root coordinator is additional.
- Every lead has exactly nine specialist subagents.
- Root-to-lead and lead-to-specialist calls use Eve `defineWorkflowTool` wrappers, `ctx.agent(id).send(..., { outputSchema })`, and await the structured child result.
- Every subagent sets `tool: false` and `defaultTools: false`. Each child runs in a fresh session and receives all required context in its message.
- Outputs are validated against a shared Zod schema.
- Agents run on demand; they are not always-on processes.
- The agent network has no GitHub/production tools, no secrets, and no authority to merge, deploy, publish, purchase or pay.
- Live Vercel deployment is pending a GitHub Login Connection on the Vercel account; the Vercel project creation attempt reported that this connection is missing.
