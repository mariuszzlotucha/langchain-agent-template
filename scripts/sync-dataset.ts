/**
 * Makes the LangSmith dataset `support-qa` equal to `evals/datasets/support-qa.jsonl`: creates
 * missing examples with their fixed ids, updates changed ones and deletes those the file no longer
 * has. Run with `npm run evals:sync` before `npm run evals`. Prints
 * `created <n>, updated <n>, deleted <n>`. Exit code 1 on any error, a bad line, an empty file or a
 * missing `LANGSMITH_API_KEY`.
 */
import { readFile } from "node:fs/promises";
import { Client } from "langsmith";
import { DATASET_NAME, parseDatasetFile } from "../evals/dataset-schema.js";
import {
  planSync,
  type RemoteExample,
  toCreateRequests,
  toUpdateRequests,
} from "../evals/sync-plan.js";
import { redactKeys } from "./redact-keys.js";

const DATASET_FILE = new URL("../evals/datasets/support-qa.jsonl", import.meta.url);

function describeError(error: unknown): string {
  const keys = { LANGSMITH_API_KEY: process.env.LANGSMITH_API_KEY };
  if (error instanceof Error) return redactKeys(`${error.name}: ${error.message}`, keys);
  return "Unknown error";
}

async function main(): Promise<void> {
  try {
    const apiKey = process.env.LANGSMITH_API_KEY;
    if (apiKey === undefined || apiKey === "") {
      throw new Error("LANGSMITH_API_KEY is required to sync the dataset");
    }
    const local = parseDatasetFile(await readFile(DATASET_FILE, "utf8"));
    const client = new Client({ apiKey });
    const dataset = (await client.hasDataset({ datasetName: DATASET_NAME }))
      ? await client.readDataset({ datasetName: DATASET_NAME })
      : await client.createDataset(DATASET_NAME, {
          description: "Support agent evals, synced from evals/datasets/support-qa.jsonl",
        });
    const remote: RemoteExample[] = [];
    for await (const example of client.listExamples({ datasetId: dataset.id })) {
      remote.push({ id: example.id, inputs: example.inputs, outputs: example.outputs });
    }
    const plan = planSync(local, remote);
    if (plan.create.length > 0)
      await client.createExamples(toCreateRequests(plan.create, dataset.id));
    if (plan.update.length > 0)
      await client.updateExamples(toUpdateRequests(plan.update, dataset.id));
    if (plan.remove.length > 0) await client.deleteExamples(plan.remove);
    process.stdout.write(
      `created ${plan.create.length}, updated ${plan.update.length}, deleted ${plan.remove.length}\n`,
    );
  } catch (error) {
    process.stderr.write(`${describeError(error)}\n`);
    process.exitCode = 1;
  }
}

await main();
