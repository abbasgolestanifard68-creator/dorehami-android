import { defineAgent } from "eve";
export default defineAgent({
  description: "Specialist متخصص گزارش مالی، تقلب و کنترل دسترسی. گزارش مالی، کنترل تقلب و محدودسازی دسترسی. The specialist returns structured findings, recommendations, risks, tests and actual status. Pass all context because this is a fresh isolated session.",
  model: "openai/gpt-6-luna",
  defaultTools: false,
  tool: false,
});
