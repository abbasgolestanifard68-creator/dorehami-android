import { z } from "zod";

export const AGENT_OUTPUT_SCHEMA = z.object({
  summary: z.string().describe("Concise summary of the specialist's work."),
  findings: z.array(z.string()).describe("Evidence-based findings; label assumptions explicitly."),
  recommendations: z.array(z.string()).describe("Concrete next actions, ordered by priority."),
  risks: z.array(z.string()).describe("Risks, limitations, and unresolved questions."),
  tests: z.array(z.string()).describe("Tests performed or tests required; never claim an unrun test passed."),
  status: z.enum(["proposal", "review-ready", "tested", "blocked"]).describe("Actual state of the work."),
});
