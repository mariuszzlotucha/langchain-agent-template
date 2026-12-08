import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ChatAnthropic } from "@langchain/anthropic";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatOpenAI } from "@langchain/openai";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { toAppError } from "../../../src/errors/app-error.js";
import { isModelFailure } from "../../../src/middleware/circuit-breaker.js";
import { TimedChatOpenRouter } from "../../../src/models/timed-chat-openrouter.js";

/**
 * Pins how the real provider SDKs report a failed call, so an SDK upgrade that changes the shape
 * of the error fails here. The model circuit counts a call as a failure of the provider only when
 * `toAppError` gives UPSTREAM_UNAVAILABLE or RUN_TIMEOUT (`isModelFailure`); the timeouts are in
 * `provider-timeouts.test.ts`. Each SDK talks to a local server; no network and no keys.
 */
let server: Server;
let url: string;
/** Base URL of a port nothing listens on: the connection is refused. */
let refusedUrl: string;

beforeAll(async () => {
  // The path's last digits are the status the server answers with: `/503/...`, `/429/...`.
  server = createServer((req, res) => {
    const status = Number(/^\/(\d{3})\//.exec(req.url ?? "")?.[1] ?? 500);
    req.resume();
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { message: "provider down", type: "server_error" } }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const closed = createServer(() => {});
  await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", resolve));
  refusedUrl = `http://127.0.0.1:${(closed.address() as AddressInfo).port}`;
  await new Promise<void>((resolve) => closed.close(() => resolve()));
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const TIMEOUT = 5_000;

const openai = (baseURL: string) =>
  new ChatOpenAI({
    model: "gpt-4.1-mini",
    apiKey: "sk-test",
    configuration: { baseURL },
    maxRetries: 0,
    timeout: TIMEOUT,
  });

const anthropic = (baseURL: string) =>
  new ChatAnthropic({
    model: "claude-sonnet-4-5",
    apiKey: "sk-ant-test",
    anthropicApiUrl: baseURL,
    maxRetries: 0,
    clientOptions: { timeout: TIMEOUT },
  });

const openrouter = (baseURL: string) =>
  new TimedChatOpenRouter(
    { model: "openai/gpt-4.1-mini", apiKey: "or-test-key", baseURL, maxRetries: 0 },
    TIMEOUT,
  );

const PROVIDERS: ReadonlyArray<[string, (baseURL: string) => BaseChatModel]> = [
  ["openai", openai],
  ["anthropic", anthropic],
  ["openrouter", openrouter],
];

/** What one call of `model` rejects with. */
async function errorOf(model: BaseChatModel): Promise<unknown> {
  try {
    await model.invoke("Cześć");
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
}

describe("provider failures reach the client as UPSTREAM_UNAVAILABLE and count for the model circuit", () => {
  it.each(PROVIDERS)("%s: HTTP 503", async (_, model) => {
    const error = await errorOf(model(`${url}/503`));
    expect(toAppError(error).code).toBe("UPSTREAM_UNAVAILABLE");
    expect(isModelFailure(error)).toBe(true);
  });

  it.each(PROVIDERS)("%s: HTTP 429", async (_, model) => {
    const error = await errorOf(model(`${url}/429`));
    expect(toAppError(error).code).toBe("UPSTREAM_UNAVAILABLE");
    expect(isModelFailure(error)).toBe(true);
  });

  it.each(PROVIDERS)("%s: the connection is refused", async (_, model) => {
    const error = await errorOf(model(refusedUrl));
    expect(toAppError(error).code).toBe("UPSTREAM_UNAVAILABLE");
    expect(isModelFailure(error)).toBe(true);
  });

  it.each(PROVIDERS)("%s: HTTP 401 is not a failure of the provider", async (_, model) => {
    const error = await errorOf(model(`${url}/401`));
    expect(toAppError(error).code).toBe("INTERNAL");
    expect(isModelFailure(error)).toBe(false);
  });
});
