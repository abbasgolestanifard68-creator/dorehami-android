import { defineAgent } from "eve";
export default defineAgent({
  description: "Specialist متخصص تقلب و ریسک VPN/Proxy. risk scoring و تشخیص رفتار مشکوک؛ بدون ادعای تشخیص قطعی VPN. The specialist returns structured findings, recommendations, risks, tests and actual status. Pass all context because this is a fresh isolated session.",
  model: "openai/gpt-6-luna",
  defaultTools: false,
  tool: false,
});
