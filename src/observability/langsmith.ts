import type { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { LangChainTracer } from "@langchain/core/tracers/tracer_langchain";
// In 0.12.0 "langsmith/client.js" is the generated REST client; "langsmith/client" maps to the
// tracing Client through `exports` (ustalenie 63). Import from "langsmith" to avoid the mix-up.
import { Client, type ClientConfig } from "langsmith";
import { createAnonymizer } from "langsmith/anonymizer";
import type { Env } from "../config/env.js";
import { redactText } from "./redact.js";

/**
 * Masks every string in run inputs, outputs and errors. `maxDepth: 24` because the default 10
 * misses deep payloads such as `messages[].kwargs.content[].text`.
 *
 * Limits (ustalenie 65): strings deeper than `maxDepth` are sent unmasked; numbers and other
 * non-string values are never masked; tags do not pass through the anonymizer at all (put only
 * ids there); `redactText` knows only e-mail, PL IBAN, card and phone numbers and secrets, so
 * names or street addresses pass unmasked.
 */
export const anonymizeTraceValues = createAnonymizer((value) => redactText(value), {
  maxDepth: 24,
});

/**
 * Top-level metadata keys sent unmasked, in two groups. Ids without PII: `requestId`, `tenantId`
 * and `userIdHash` (an HMAC). Version labels from the configuration, without personal data:
 * `model`, `promptVersion` and `indexVersion`, so a filter by them always works (a digit-only
 * `INDEX_VERSION` would become `[PHONE]` or `[CARD]`).
 * A value under these keys skips `redactText` in every run: put there only ids and labels from
 * the configuration, never text from a request.
 */
export const METADATA_ID_KEYS: ReadonlySet<string> = new Set([
  "requestId",
  "tenantId",
  "userIdHash",
  "model",
  "promptVersion",
  "indexVersion",
]);

/**
 * Masks run metadata like `anonymizeTraceValues`, except the top-level id and version keys
 * (`METADATA_ID_KEYS`). Without it the anonymizer turns a digit-only `requestId` into `[CARD]`
 * or `[PHONE]` and the run cannot be found by the id from the request log. `path` is the dotted
 * key path, e.g. `"requestId"`.
 */
export const anonymizeTraceMetadata = createAnonymizer(
  (value, path) => (path !== undefined && METADATA_ID_KEYS.has(path) ? value : redactText(value)),
  { maxDepth: 24 },
);

/**
 * Pass `hideInputs`/`hideOutputs` only as `true`: an explicit `false` makes the client skip the
 * anonymizer for that field (`config.hideInputs ?? config.anonymizer`). `hideMetadata` takes the
 * place of the anonymizer for metadata (`config.hideMetadata ?? config.anonymizer`).
 */
export function traceClientOptions(
  env: Pick<Env, "LANGSMITH_API_KEY" | "LANGSMITH_HIDE_INPUTS" | "LANGSMITH_HIDE_OUTPUTS">,
): ClientConfig {
  return {
    ...(env.LANGSMITH_API_KEY === undefined ? {} : { apiKey: env.LANGSMITH_API_KEY }),
    anonymizer: anonymizeTraceValues,
    hideMetadata: anonymizeTraceMetadata,
    ...(env.LANGSMITH_HIDE_INPUTS ? { hideInputs: true } : {}),
    ...(env.LANGSMITH_HIDE_OUTPUTS ? { hideOutputs: true } : {}),
  };
}

export interface Tracing {
  client: Client | null;
  /** Pass to every agent, graph and workflow call; empty when tracing is off. */
  callbacks: BaseCallbackHandler[];
  /** Waits until queued trace batches are sent. */
  flush(): Promise<void>;
}

export function createTracing(
  env: Pick<
    Env,
    | "LANGSMITH_TRACING"
    | "LANGSMITH_API_KEY"
    | "LANGSMITH_PROJECT"
    | "LANGSMITH_HIDE_INPUTS"
    | "LANGSMITH_HIDE_OUTPUTS"
  >,
): Tracing {
  if (!env.LANGSMITH_TRACING) return { client: null, callbacks: [], flush: async () => {} };
  const client = new Client(traceClientOptions(env));
  return {
    client,
    callbacks: [new LangChainTracer({ client, projectName: env.LANGSMITH_PROJECT })],
    flush: () => client.awaitPendingTraceBatches(),
  };
}
