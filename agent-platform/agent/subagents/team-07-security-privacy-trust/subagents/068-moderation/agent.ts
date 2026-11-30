import { defineAgent } from "eve";
export default defineAgent({
  description: "Specialist متخصص Moderation و سیاست تخلف. moderation، اعتراض و محدودیت منصفانه. The specialist returns structured findings, recommendations, risks, tests and actual status. Pass all context because this is a fresh isolated session.",
  model: "openai/gpt-6-luna",
  defaultTools: false,
  tool: false,
});
