import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { datasetSha256, experimentMetadata } from "../../../evals/dataset-version.js";
import { ALL_PROMPTS } from "../../../evals/judge-prompt.js";
import { promptTag } from "../../../src/prompts/registry.js";
import { testEnv } from "../../support/test-env.js";

/** SHA-256 of the three bytes `abc`. */
const ABC_SHA256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

describe("datasetSha256", () => {
  let root: string | undefined;

  /** A file with `content` in a new temporary directory; `afterEach` removes it. */
  const fileWith = async (content: string | Uint8Array): Promise<string> => {
    root = await mkdtemp(join(tmpdir(), "dataset-version-"));
    const path = join(root, "dataset.jsonl");
    await writeFile(path, content);
    return path;
  };

  afterEach(async () => {
    if (root !== undefined) await rm(root, { recursive: true, force: true });
    root = undefined;
  });

  it("gives the SHA-256 of the file as hex for a string path", async () => {
    expect(await datasetSha256(await fileWith("abc"))).toBe(ABC_SHA256);
  });

  it("gives the same hash for a file URL", async () => {
    expect(await datasetSha256(pathToFileURL(await fileWith("abc")))).toBe(ABC_SHA256);
  });

  it("hashes the bytes of the file, not its text decoded as UTF-8", async () => {
    // 0xff is not valid UTF-8: decoding would replace it and change the hash.
    const bytes = new Uint8Array([0xff, 0x00, 0x61, 0x62, 0x63, 0x0a]);
    expect(await datasetSha256(await fileWith(bytes))).toBe(
      "23104e4e978233fd83cc3dc90a03b1cb5810f385eb2af209c2bf58bbc93a5472",
    );
  });

  it("gives another hash after one character of the file changes", async () => {
    expect(await datasetSha256(await fileWith("abd"))).not.toBe(ABC_SHA256);
  });
});

describe("experimentMetadata", () => {
  const DATASET_SHA256 = "d".repeat(64);

  it("has the model, the judge model, the five prompt tags, the index version and the dataset hash", () => {
    expect(experimentMetadata(testEnv(), DATASET_SHA256)).toEqual({
      model: "openai:gpt-4.1-mini",
      judgeModel: "openai:gpt-4.1-mini",
      prompts: [
        "support@1",
        "multi_query@1",
        "triage_classify@1",
        "triage_draft@1",
        "groundedness_judge@1",
      ],
      indexVersion: "v1",
      datasetSha256: DATASET_SHA256,
    });
  });

  it("lists every versioned prompt, in the order of ALL_PROMPTS", () => {
    const { prompts } = experimentMetadata(testEnv(), DATASET_SHA256);
    expect(prompts).toEqual(ALL_PROMPTS.map(promptTag));
    expect(prompts).toHaveLength(5);
  });

  it("gives a set JUDGE_MODEL as judgeModel, apart from model", () => {
    const env = testEnv({ JUDGE_MODEL: "openai:gpt-4.1" });
    const metadata = experimentMetadata(env, DATASET_SHA256);
    expect(metadata.judgeModel).toBe("openai:gpt-4.1");
    expect(metadata.model).toBe("openai:gpt-4.1-mini");
    expect(metadata.judgeModel).not.toBe(metadata.model);
  });

  it("takes the model from MODEL and the index version from INDEX_VERSION", () => {
    const env = testEnv({ MODEL: "anthropic:claude-sonnet-4-5", INDEX_VERSION: "v2" });
    expect(experimentMetadata(env, DATASET_SHA256)).toMatchObject({
      model: "anthropic:claude-sonnet-4-5",
      indexVersion: "v2",
    });
  });
});
