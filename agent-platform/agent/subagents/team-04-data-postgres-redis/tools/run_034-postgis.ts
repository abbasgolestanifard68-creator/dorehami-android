import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import { askSubagent } from "../../../lib/subagent.js";
import { AGENT_OUTPUT_SCHEMA } from "../../../lib/agent-output-schema.js";

export default defineWorkflowTool({
  description: "Specialist متخصص PostGIS و جست‌وجوی مکانی. داده مکانی و جست‌وجوی شعاعی. The specialist returns structured findings, recommendations, risks, tests and actual status. Pass all context because this is a fresh isolated session.",
  inputSchema: z.object({ message: z.string().min(1).max(20000).describe("All context, constraints, and expected deliverables; the specialist sees no other conversation.") }),
  outputSchema: AGENT_OUTPUT_SCHEMA,
  async execute({ message }, ctx) {
    "use workflow";
    return await askSubagent(ctx, "034-postgis", message, AGENT_OUTPUT_SCHEMA);
  },
});
