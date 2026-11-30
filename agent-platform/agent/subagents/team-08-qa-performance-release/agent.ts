import { defineAgent } from "eve";
export default defineAgent({
  description: "Domain lead رهبر کیفیت و معیار پذیرش for QA، عملکرد و انتشار. Coordinate nine specialists via structured child-agent tools; return reviewed findings, recommendations, risks and tests.",
  model: "openai/gpt-6-luna",
  defaultTools: false,
  tool: false,
});
