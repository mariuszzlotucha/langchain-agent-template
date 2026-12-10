import { createServer, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { ChatAnthropic } from "@langchain/anthropic";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatOpenAI } from "@langchain/openai";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InMemoryTicketRepository } from "../../../src/adapters/in-memory-ticket-repository.js";
import { InMemoryUsageLedger } from "../../../src/adapters/in-memory-usage-ledger.js";
import { askSupportAgent } from "../../../src/agents/support/ask.js";
import { createSupportAgent } from "../../../src/agents/support/support.agent.js";
import { toAppError } from "../../../src/errors/app-error.js";
import { TimedChatOpenRouter } from "../../../src/models/timed-chat-openrouter.js";
import { createLogger } from "../../../src/observability/logger.js";
import { createUsageRecorder } from "../../../src/observability/model-usage.js";
import { systemClock } from "../../../src/ports/clock.js";
import { RecordingMetrics } from "../../fakes/recording-metrics.js";
import { staticRetriever } from "../../support/kb-retriever.js";
import { TEST_CANARY } from "../../support/test-canary.js";
import { TEST_CONTEXT } from "../../support/test-identity.js";

/**
 * Pins how the real provider SDKs report a timeout, so an SDK upgrade that changes it fails here.
 * Each SDK talks to a local server that never answers; no network and no keys.
 */
let server: Server;
let url: string;
const sockets = new Set<Socket>();

beforeAll(async () => {
  server = createServer(() => {});
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  for (const socket of sockets) socket.destroy();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const LONG = 60_000;
const SHORT = 300;

const openai = (timeout: number) =>
  new ChatOpenAI({
    model: "gpt-4.1-mini",
    apiKey: "sk-test",
    configuration: { baseURL: url },
    maxRetries: 0,
    timeout,
  });

const anthropic = (timeout: number) =>
  new ChatAnthropic({
    model: "claude-sonnet-4-5",
    apiKey: "sk-ant-test",
    anthropicApiUrl: url,
    maxRetries: 0,
    clientOptions: { timeout },
  });

const openrouter = (timeoutMs: number) =>
  new TimedChatOpenRouter(
    { model: "openai/gpt-4.1-mini", apiKey: "or-test-key", baseURL: url, maxRetries: 0 },
    timeoutMs,
  );

const logger = createLogger({ LOG_LEVEL: "fatal" });
const usage = createUsageRecorder({
  logger,
  prices: { asOf: "2026-12-05", source: "test", models: {} },
});

/** Error code the client gets for one agent turn on `model` with the given run signal. */
async function codeFor(model: BaseChatModel, signal: AbortSignal): Promise<string> {
  const agent = createSupportAgent({
    canary: TEST_CANARY,
    model,
    tickets: new InMemoryTicketRepository([]),
    retriever: staticRetriever(),
  });
  try {
    await askSupportAgent(
      {
        agent,
        spec: "test:m",
        versions: { model: "openai:gpt-4.1-mini", prompt: "support@1,multi_query@1", index: "v1" },
        usage,
        callbacks: [],
        logger,
        metrics: new RecordingMetrics(),
        usageLedger: new InMemoryUsageLedger(),
        clock: systemClock,
        canary: TEST_CANARY,
      },
      "Cześć",
      {
        signal,
        recursionLimit: 25,
        context: TEST_CONTEXT,
      },
    );
  } catch (error) {
    return toAppError(error).code;
  }
  throw new Error("expected the call to fail");
}

describe("provider timeouts reach the client as RUN_TIMEOUT", () => {
  it.each([
    ["openai", () => openai(LONG)],
    ["anthropic", () => anthropic(LONG)],
    ["openrouter", () => openrouter(LONG)],
  ])("%s: the run time limit passes", async (_, model) => {
    expect(await codeFor(model(), AbortSignal.timeout(SHORT))).toBe("RUN_TIMEOUT");
  });

  it.each([
    ["openai", () => openai(SHORT)],
    ["anthropic", () => anthropic(SHORT)],
    ["openrouter", () => openrouter(SHORT)],
  ])("%s: the model's own timeout passes", async (_, model) => {
    expect(await codeFor(model(), AbortSignal.timeout(LONG))).toBe("RUN_TIMEOUT");
  });

  it("openai: an abort by the caller stays RUN_ABORTED", async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 50);
    expect(await codeFor(openai(LONG), controller.signal)).toBe("RUN_ABORTED");
  });
});
