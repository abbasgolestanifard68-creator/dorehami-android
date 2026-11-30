import { defineAgent } from "eve";

export default defineAgent({
  description: "Central Dorehami coordinator. Delegate to ten domain-lead subagents; each lead can invoke its nine specialist subagents using structured workflow tools.",
  model: "openai/gpt-6.1-sol",
  defaultTools: false,
});
