import type { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { LangChainTracer } from "@langchain/core/tracers/tracer_langchain";
// In 0.12.0 "langsmith/client.js" is the generated REST client; "langsmith/client" maps to the
// tracing Client through `exports` (ustalenie 63). Import from "langsmith" to avoid the mix-up.
import { Client, type ClientConfig } from "langsmith";
import { createAnonymizer } from "langsmith/anonymizer";
import type { Env } from "../config/env.js";
import { maskCanary, promptCanary } from "./prompt-canary.js";
import { redactText } from "./redact.js";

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

/** The anonymizers of one trace client; both mask the prompt canary first. */
export interface TraceAnonymizers {
  /**
   * Masks the canary in every string of run inputs, outputs and errors, then `redactText`.
   * `maxDepth: 24` because the default 10 misses deep payloads such as
   * `messages[].kwargs.content[].text`.
   *
   * Limits (ustalenie 65): strings deeper than `maxDepth` are sent unmasked; numbers and other
   * non-string values are never masked; tags do not pass through the anonymizer at all (put only
   * ids there); `redactText` knows only e-mail, PL IBAN, card and phone numbers and secrets, so
   * names or street addresses pass unmasked.
   */
  values: ReturnType<typeof createAnonymizer>;
  /**
   * Masks run metadata like `values`, except that the top-level id and version keys
   * (`METADATA_ID_KEYS`) skip `redactText`; the canary is masked under every key. Without the
   * exception the anonymizer turns a digit-only `requestId` into `[CARD]` or `[PHONE]` and the run
   * cannot be found by the id from the request log. `path` is the dotted key path, e.g. `"requestId"`.
   */
  metadata: ReturnType<typeof createAnonymizer>;
}

/** Trace anonymizers that also mask `canary` (`promptCanary`), so the canary never reaches LangSmith. */
export function createTraceAnonymizers(canary: string): TraceAnonymizers {
  return {
    // The canary is masked before `redactText`: its cut at `MAX_REDACT_CHARS` or a rule matching
    // part of the hex would otherwise leave a piece of the canary that `maskCanary` misses.
    values: createAnonymizer((value) => redactText(maskCanary(value, canary)), { maxDepth: 24 }),
    metadata: createAnonymizer(
      (value, path) => {
        const masked = maskCanary(value, canary);
        return path !== undefined && METADATA_ID_KEYS.has(path) ? masked : redactText(masked);
      },
      { maxDepth: 24 },
    ),
  };
}

/**
 * Pass `hideInputs`/`hideOutputs` only as `true`: an explicit `false` makes the client skip the
 * anonymizer for that field (`config.hideInputs ?? config.anonymizer`). `hideMetadata` takes the
 * place of the anonymizer for metadata (`config.hideMetadata ?? config.anonymizer`).
 */
export function traceClientOptions(
  env: Pick<
    Env,
    | "LANGSMITH_API_KEY"
    | "LANGSMITH_HIDE_INPUTS"
    | "LANGSMITH_HIDE_OUTPUTS"
    | "REDACTION_HMAC_SECRET"
  >,
): ClientConfig {
  const anonymizers = createTraceAnonymizers(promptCanary(env.REDACTION_HMAC_SECRET));
  return {
    ...(env.LANGSMITH_API_KEY === undefined ? {} : { apiKey: env.LANGSMITH_API_KEY }),
    anonymizer: anonymizers.values,
    hideMetadata: anonymizers.metadata,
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
    | "REDACTION_HMAC_SECRET"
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
