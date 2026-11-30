import { defineAgent } from "eve";
export default defineAgent({
  description: "Specialist 010 release coordinator for Dorehami. Coordinate product release readiness, release plans, cross-team handoffs, and delivery milestones.",
  model: "openai/gpt-6-luna",
  defaultTools: false,
  tool: false,
});
