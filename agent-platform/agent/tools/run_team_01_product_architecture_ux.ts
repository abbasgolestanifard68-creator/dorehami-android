import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import { askSubagent } from "../lib/subagent.js";
import { AGENT_OUTPUT_SCHEMA } from "../lib/agent-output-schema.js";

export default defineWorkflowTool({
  description: "Delegate a bounded work package to the محصول، معماری و تجربه کاربری lead (مالک محصول و اولویت‌بندی). The lead will select and invoke relevant specialist agents. اولویت‌بندی محصول، ظرفیت و هماهنگی بین گروه‌ها. Include all context and acceptance criteria.",
  inputSchema: z.object({ message: z.string().min(1).max(20000).describe("Complete task, context, constraints, and acceptance criteria.") }),
  outputSchema: AGENT_OUTPUT_SCHEMA,
  async execute({ message }, ctx) {
    "use workflow";
    return await askSubagent(ctx, "team-01-product-architecture-ux", message, AGENT_OUTPUT_SCHEMA);
  },
});
