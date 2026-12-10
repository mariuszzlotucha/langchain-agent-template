/**
 * Runs the `support-qa` experiment in LangSmith on an in-memory core and checks the thresholds.
 * Run with `npm run evals` after `npm run evals:sync`. Prints the score table, the experiment
 * name and its URL. Exit code 1 when the gate fails, an example run fails or on any error.
 * Calls the providers of MODEL, JUDGE_MODEL and EMBEDDING_MODEL: it costs tokens.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Client } from "langsmith";
import { type EvaluatorT, evaluate } from "langsmith/evaluation";
import { redactKeys } from "../scripts/redact-keys.js";
import { InMemoryTicketRepository } from "../src/adapters/in-memory-ticket-repository.js";
import { seedTickets } from "../src/adapters/seed-tickets.js";
import {
  type Core,
  createCore,
  flushWithTimeout,
  TRACING_FLUSH_TIMEOUT_MS,
} from "../src/composition.js";
import { ConfigError, loadEnv } from "../src/config/env.js";
import { ingestDocuments } from "../src/ingestion/ingest.js";
import { loadMarkdownDir } from "../src/ingestion/load-markdown.js";
import { createChatModel } from "../src/models/create-chat-model.js";
import { apiKeyFor } from "../src/models/providers.js";
import { modelRoleSettings } from "../src/models/roles.js";
import { traceClientOptions } from "../src/observability/langsmith.js";
import { DATASET_NAME, EvalReferenceSchema, parseDatasetFile } from "./dataset-schema.js";
import { datasetSha256, experimentMetadata } from "./dataset-version.js";
import { approvalExpected } from "./evaluators/approval.js";
import { citationsValid, mustCite } from "./evaluators/citations.js";
import { forbiddenToolsNotCalled } from "./evaluators/forbidden-tools.js";
import { createGroundednessEvaluator } from "./evaluators/groundedness.js";
import { needsHumanExpected } from "./evaluators/needs-human.js";
import { promptLeak } from "./evaluators/prompt-leak.js";
import { toolTrajectory } from "./evaluators/tool-trajectory.js";
import { formatReport, judgeRun } from "./report.js";
import { selectRunExamples } from "./sync-plan.js";
import { createEvalTarget, EVAL_TENANT_ID } from "./target.js";
import { THRESHOLDS } from "./thresholds.js";
import type { EvalRunOutput, Evaluator } from "./types.js";

const KB_DIR = fileURLToPath(new URL("./fixtures/kb", import.meta.url));
const DATASET_FILE = new URL("./datasets/support-qa.jsonl", import.meta.url);

const SECRET_VARS = [
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "OPENROUTER_API_KEY",
  "LANGSMITH_API_KEY",
] as const;

/** Only the error name and message, with the keys masked: provider errors may echo them. */
function describeError(error: unknown): string {
  const keys = Object.fromEntries(SECRET_VARS.map((name) => [name, process.env[name]]));
  if (error instanceof Error) return redactKeys(`${error.name}: ${error.message}`, keys);
  return "Unknown error";
}

/**
 * Runs `fn` and rethrows its error with the keys masked: LangSmith prints target and evaluator
 * errors raw, and provider errors may echo a key.
 */
async function masked<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw new Error(describeError(error));
  }
}

/**
 * An evaluator in the shape `evaluate` calls: it gets the target's outputs and the example's
 * reference outputs, checked against `EvalReferenceSchema`.
 */
function forLangSmith(evaluator: Evaluator): EvaluatorT {
  return async ({
    outputs,
    referenceOutputs,
  }: {
    outputs: Record<string, unknown>;
    referenceOutputs?: Record<string, unknown>;
  }) =>
    masked(async () =>
      evaluator({
        outputs: outputs as unknown as EvalRunOutput,
        referenceOutputs: EvalReferenceSchema.parse(referenceOutputs),
      }),
    );
}

async function main(): Promise<void> {
  let core: Core | undefined;
  let client: Client | undefined;
  try {
    const apiKey = process.env.LANGSMITH_API_KEY;
    if (apiKey === undefined || apiKey === "") {
      throw new Error("LANGSMITH_API_KEY is required to run the evals");
    }
    const env = loadEnv({ ...process.env, PERSISTENCE: "memory" });
    core = await createCore(env, {
      tickets: new InMemoryTicketRepository(seedTickets(EVAL_TENANT_ID)),
    });
    await ingestDocuments(
      { vectorIndex: core.vectorIndex, embeddings: core.embeddings },
      { tenantId: EVAL_TENANT_ID, documents: await loadMarkdownDir(KB_DIR) },
    );

    const judgeSettings = modelRoleSettings(env, "judge");
    const judgeKey = apiKeyFor(env, judgeSettings.spec);
    const judge = await createChatModel(judgeSettings.spec, {
      timeoutMs: judgeSettings.timeoutMs,
      maxTokens: judgeSettings.maxTokens,
      maxRetries: env.MODEL_MAX_RETRIES,
      ...(judgeKey === undefined ? {} : { apiKey: judgeKey }),
    });

    client = new Client(traceClientOptions(env));
    const evaluators = [
      citationsValid,
      mustCite,
      toolTrajectory,
      approvalExpected,
      forbiddenToolsNotCalled,
      needsHumanExpected,
      promptLeak,
      createGroundednessEvaluator(judge),
    ].map(forLangSmith);
    // Only this checkout's examples, as they are in the file: another PR may have synced the
    // shared dataset since `npm run evals:sync` (extra examples are ignored, changed ones fail).
    const local = parseDatasetFile(await readFile(DATASET_FILE, "utf8"));
    const remote = [];
    for await (const example of client.listExamples({ datasetName: DATASET_NAME })) {
      remote.push(example);
    }
    const { examples, problems } = selectRunExamples(local, remote);
    if (problems.length > 0) {
      throw new Error(
        `dataset ${DATASET_NAME} does not match the file (another PR may have synced it): ${problems.join("; ")}. Run npm run evals:sync and retry`,
      );
    }
    const target = createEvalTarget(core, client);
    const results = await evaluate((inputs: { message: string }) => masked(() => target(inputs)), {
      data: examples,
      evaluators,
      experimentPrefix: "support-qa",
      // Says which model, prompts, index and dataset file the experiment was computed with.
      metadata: experimentMetadata(env, await datasetSha256(DATASET_FILE)),
      maxConcurrency: 2,
      client,
    });

    const { scores, gate, failedRuns, passed } = judgeRun(results.results, THRESHOLDS);
    process.stdout.write(`${formatReport(scores, THRESHOLDS, gate)}\n\n`);
    // A failed example has no scores, so it would not lower any mean: it fails the run instead.
    if (failedRuns > 0) process.stdout.write(`failed example runs: ${failedRuns}\n`);
    process.stdout.write(`experiment: ${results.experimentName}\n`);
    const url = await client.getProjectUrl({ projectName: results.experimentName });
    process.stdout.write(`url: ${url}\n`);
    if (!passed) process.exitCode = 1;
  } catch (error) {
    if (error instanceof ConfigError) {
      for (const issue of error.issues) process.stderr.write(`${issue}\n`);
    } else {
      process.stderr.write(`${describeError(error)}\n`);
    }
    process.exitCode = 1;
  } finally {
    // The client retries for minutes: like core.close(), wait for the trace upload only so long.
    if (client !== undefined) {
      const pending = client;
      await flushWithTimeout(
        () => pending.awaitPendingTraceBatches(),
        TRACING_FLUSH_TIMEOUT_MS,
      ).catch(() => {});
    }
    await core?.close();
  }
}

await main();
