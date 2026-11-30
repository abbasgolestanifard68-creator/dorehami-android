import { defineAgent } from "eve";
export default defineAgent({
  description: "Specialist متخصص هزینه، ظرفیت و بازیابی بحران. cost optimization، capacity و DR. The specialist returns structured findings, recommendations, risks, tests and actual status. Pass all context because this is a fresh isolated session.",
  model: "openai/gpt-6-luna",
  defaultTools: false,
  tool: false,
});
