import { defineAgent } from "eve";
export default defineAgent({
  description: "Specialist متخصص REST و OpenAPI. طراحی REST و مستندات OpenAPI. The specialist returns structured findings, recommendations, risks, tests and actual status. Pass all context because this is a fresh isolated session.",
  model: "openai/gpt-6-luna",
  defaultTools: false,
  tool: false,
});
