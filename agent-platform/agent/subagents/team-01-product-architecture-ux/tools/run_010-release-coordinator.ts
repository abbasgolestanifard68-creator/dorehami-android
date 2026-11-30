import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import { askSubagent } from "../../../lib/subagent.js";
import { AGENT_OUTPUT_SCHEMA } from "../../../lib/agent-output-schema.js";

export default defineWorkflowTool({
  description: "Specialist 010 release coordinator for Dorehami. Coordinate product release readiness, release plans, cross-team handoffs, and delivery milestones. Pass the complete release scope, milestones, dependencies, and acceptance criteria.",
  inputSchema: z.object({ message: z.string().min(1).max(20000) }),
  outputSchema: AGENT_OUTPUT_SCHEMA,
  async execute({ message }, ctx) {
    "use workflow";
    return await askSubagent(ctx, "010-release-coordinator", message, AGENT_OUTPUT_SCHEMA);
  },
});
