import { defineAgent } from "eve";
export default defineAgent({
  description: "Specialist متخصص Backup، Restore و نگهداری. پشتیبان‌گیری و آزمون بازیابی. The specialist returns structured findings, recommendations, risks, tests and actual status. Pass all context because this is a fresh isolated session.",
  model: "openai/gpt-6-luna",
  defaultTools: false,
  tool: false,
});
