import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import { askSubagent } from "../../../lib/subagent.js";
import { AGENT_OUTPUT_SCHEMA } from "../../../lib/agent-output-schema.js";

export default defineWorkflowTool({
  description: "Specialist متخصص تحلیل محصول و شاخص رشد. product analytics و KPI. The specialist returns structured findings, recommendations, risks, tests and actual status. Pass all context because this is a fresh isolated session.",
  inputSchema: z.object({ message: z.string().min(1).max(20000).describe("All context, constraints, and expected deliverables; the specialist sees no other conversation.") }),
  outputSchema: AGENT_OUTPUT_SCHEMA,
  async execute({ message }, ctx) {
    "use workflow";
    return await askSubagent(ctx, "096-growth-analytics", message, AGENT_OUTPUT_SCHEMA);
  },
});
