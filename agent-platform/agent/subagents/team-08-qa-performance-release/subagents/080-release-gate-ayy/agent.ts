import { defineAgent } from "eve";
export default defineAgent({ description: "Dorehami specialist 080: متخصص Release Gate و تأیید نسخه. Focus on معیار Go/No-Go و شواهد انتشار. Return actionable, evidence-based findings, acceptance criteria, dependencies, risks, and tests. Never claim unperformed work.", model: "openai/gpt-6-luna" });
