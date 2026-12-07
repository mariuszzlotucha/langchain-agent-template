import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Env } from "../src/config/env.js";
import { promptTag } from "../src/prompts/registry.js";
import { ALL_PROMPTS } from "./judge-prompt.js";

/** SHA-256 of the bytes of the file, as hex. Any change of the dataset file gives another hash. */
export async function datasetSha256(path: string | URL): Promise<string> {
  return createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}

/** What an eval experiment was computed with; LangSmith shows it as the experiment metadata. */
export interface ExperimentMetadata {
  /** The model set in `MODEL`; the one that answered is in `ls_model_name` of the LLM run. */
  model: string;
  /** `JUDGE_MODEL`: the judge model moves the groundedness scores like its prompt does. */
  judgeModel: string;
  /** Tag of every versioned prompt, in the order of `ALL_PROMPTS`. */
  prompts: string[];
  /** `INDEX_VERSION`: the configured index version, not the state of the index. */
  indexVersion: string;
  datasetSha256: string;
}

/** Metadata of the `evaluate` experiment for `env` and the hash of the dataset file. */
export function experimentMetadata(
  env: Pick<Env, "MODEL" | "JUDGE_MODEL" | "INDEX_VERSION">,
  datasetSha256: string,
): ExperimentMetadata {
  return {
    model: env.MODEL,
    judgeModel: env.JUDGE_MODEL,
    prompts: ALL_PROMPTS.map(promptTag),
    indexVersion: env.INDEX_VERSION,
    datasetSha256,
  };
}
