import { defineAgent } from "eve";
export default defineAgent({
  description: "Specialist متخصص Abstraction ارائه‌دهنده نقشه. لایه قابل‌تعویض provider نقشه. The specialist returns structured findings, recommendations, risks, tests and actual status. Pass all context because this is a fresh isolated session.",
  model: "openai/gpt-6-luna",
  defaultTools: false,
  tool: false,
});
