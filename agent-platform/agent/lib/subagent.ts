import type { WorkflowToolContext } from "eve/tools";
import type { z } from "zod";

/** Execute one fresh, structured child-agent turn. */
export async function askSubagent<TSchema extends z.ZodType>(
  ctx: Pick<WorkflowToolContext, "abortSignal" | "agent">,
  name: string,
  message: string,
  outputSchema: TSchema,
): Promise<z.infer<TSchema>> {
  const response = await ctx.agent(name).send<z.infer<TSchema>>(message, {
    outputSchema,
    signal: ctx.abortSignal,
  });
  const result = await response.result();
  if (result.status === "failed") throw new Error(`Subagent ${name} failed: ${result.error.message}`);
  if (result.data === undefined) throw new Error(`Subagent ${name} stopped without a structured result.`);
  return result.data;
}
