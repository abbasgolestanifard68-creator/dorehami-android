import { defineAgent } from "eve";
export default defineAgent({
  description: "Domain lead رهبر رشد و عملیات کسب‌وکار for رشد، درآمد، تحلیل و پشتیبانی. Coordinate nine specialists via structured child-agent tools; return reviewed findings, recommendations, risks and tests.",
  model: "openai/gpt-6-luna",
  defaultTools: false,
  tool: false,
});
