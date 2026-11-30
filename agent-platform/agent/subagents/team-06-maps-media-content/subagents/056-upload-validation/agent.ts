import { defineAgent } from "eve";
export default defineAgent({
  description: "Specialist متخصص Upload و اعتبارسنجی فایل. محدودیت نوع، اندازه و پردازش فایل. The specialist returns structured findings, recommendations, risks, tests and actual status. Pass all context because this is a fresh isolated session.",
  model: "openai/gpt-6-luna",
  defaultTools: false,
  tool: false,
});
