import { createServer, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { ChatOpenRouter } from "@langchain/openrouter";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TimedChatOpenRouter } from "../../../src/models/timed-chat-openrouter.js";

/** Local server that accepts requests and never answers. */
let server: Server;
let baseURL: string;
const sockets = new Set<Socket>();

beforeAll(async () => {
  server = createServer(() => {});
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  baseURL = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  for (const socket of sockets) socket.destroy();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const model = (timeoutMs: number) =>
  new TimedChatOpenRouter(
    { model: "openai/gpt-4.1-mini", apiKey: "or-test-key", baseURL, maxRetries: 6 },
    timeoutMs,
  );

/** Error thrown by `run`, with the time it took. */
async function failure(run: () => Promise<unknown>): Promise<{ error: unknown; ms: number }> {
  const start = performance.now();
  try {
    await run();
  } catch (error) {
    return { error, ms: performance.now() - start };
  }
  throw new Error("expected the call to fail");
}

describe("TimedChatOpenRouter", () => {
  it("keeps the base class name for serialization and traces", () => {
    expect(TimedChatOpenRouter.lc_name()).toBe("ChatOpenRouter");
    expect(model(300)).toBeInstanceOf(ChatOpenRouter);
  });

  it("aborts invoke with TimeoutError when the server does not answer", async () => {
    const { error, ms } = await failure(() => model(300).invoke("Cześć"));
    expect(error).toMatchObject({ name: "TimeoutError" });
    expect(ms).toBeLessThan(2000);
  });

  it("aborts stream with TimeoutError when the server does not answer", async () => {
    const { error, ms } = await failure(async () => {
      for await (const _chunk of await model(300).stream("Cześć")) {
        // drain
      }
    });
    expect(error).toMatchObject({ name: "TimeoutError" });
    expect(ms).toBeLessThan(2000);
  });

  it("aborts streamEvents with TimeoutError when the server does not answer", async () => {
    // streamEvents() without a version and LangGraph's messages-v2 stream use
    // _streamChatModelEvents, which in ChatOpenRouter does its own fetch.
    const { error, ms } = await failure(async () => {
      for await (const _event of model(300).streamEvents("Cześć")) {
        // drain
      }
    });
    expect(error).toMatchObject({ name: "TimeoutError" });
    expect(ms).toBeLessThan(2000);
  });

  it("an external signal still aborts earlier", async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new Error("caller aborted")), 50);
    const { error, ms } = await failure(() =>
      model(5000).invoke("Cześć", { signal: controller.signal }),
    );
    expect(error).toMatchObject({ message: "caller aborted" });
    expect(ms).toBeLessThan(2000);
  });
});
