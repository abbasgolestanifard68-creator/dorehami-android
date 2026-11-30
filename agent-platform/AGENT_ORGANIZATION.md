# Dorehami — 100-agent hierarchy with real delegation

- Central coordinator: 1 Eve root agent.
- Domain leads: 10 Eve subagents.
- Specialists: 90 nested Eve subagents.
- The 10 leads are counted inside the 100; the root coordinator is additional.
- Every lead has nine specialist subagents.
- Root-to-lead and lead-to-specialist calls are exposed through Eve `defineWorkflowTool` wrappers, which use `ctx.agent(id).send(..., { outputSchema })` and await the structured child result.
- Each subagent sets `tool: false` and `defaultTools: false`; children inherit no parent capabilities, so all needed context is passed explicitly.
- Agents run on demand in fresh child sessions; they are not always-on processes.
- All outputs are validated against a common Zod schema.
- The agent network has no GitHub/production tools, no secrets, and no authority to merge, deploy, publish, purchase or pay.
- The project requires an authenticated Vercel deployment for live execution. A GitHub Login Connection must be added to the Vercel account before the repository can be linked.
