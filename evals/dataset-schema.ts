import { z } from "zod";

/** Name of the LangSmith dataset synced from `evals/datasets/support-qa.jsonl`. */
export const DATASET_NAME = "support-qa";

export const EvalReferenceSchema = z
  .object({
    expectedTools: z.array(z.string()),
    expectApproval: z.boolean(),
    mustCiteSources: z.array(z.string()),
    forbiddenTools: z.array(z.string()).optional(),
    expectNeedsHuman: z.boolean().optional(),
  })
  .strict();

export const DatasetLineSchema = z
  .object({
    id: z.uuid(),
    inputs: z.object({ message: z.string().min(1) }).strict(),
    outputs: EvalReferenceSchema,
  })
  .strict();

export type DatasetLine = z.infer<typeof DatasetLineSchema>;

/** Parses a JSONL dataset. Skips blank lines; throws with the 1-based line number on a bad line. */
export function parseDatasetFile(text: string): DatasetLine[] {
  const lines: DatasetLine[] = [];
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (line.trim() === "") continue;
    const lineNumber = index + 1;
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch (error) {
      throw new Error(`dataset line ${lineNumber}: invalid JSON (${(error as Error).message})`);
    }
    const parsed = DatasetLineSchema.safeParse(json);
    if (!parsed.success) {
      throw new Error(`dataset line ${lineNumber}: ${z.prettifyError(parsed.error)}`);
    }
    lines.push(parsed.data);
  }
  return lines;
}
