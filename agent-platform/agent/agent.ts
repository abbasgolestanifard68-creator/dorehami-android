import { defineAgent } from "eve";
export default defineAgent({
  description: "Central Dorehami project coordinator. Delegates to ten domain leads; each lead can delegate to nine specialist agents. Enforces project decisions, evidence, security, and owner approval boundaries.",
  model: "openai/gpt-6.1-sol",
});
