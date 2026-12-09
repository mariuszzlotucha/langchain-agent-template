import { Body, Controller, HttpCode, Post, UseInterceptors } from "@nestjs/common";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AnyIdentity } from "../../../src/api/common/auth/access.decorator.js";
import { IdempotencyInterceptor } from "../../../src/api/common/idempotency/idempotency.interceptor.js";
import { IdempotencyCleanup } from "../../../src/api/common/idempotency/idempotency-cleanup.js";
import { requestHash, stableStringify } from "../../../src/api/common/idempotency/request-hash.js";
import type { Core } from "../../../src/composition.js";
import { AppError } from "../../../src/errors/app-error.js";
import { authHeaders } from "../../support/auth-headers.js";
import { startTestApp, type TestApp } from "../../support/http-app.js";
import { TEST_IDENTITY } from "../../support/test-identity.js";

type ErrorBody = { error: { code: string; message: string; requestId: string } };

/** Calls of the test handler; module state, because Vitest emits no metadata for injection. */
let calls = 0;
let failNext = false;

// `@AnyIdentity()`, not `@Public()`: the interceptor needs `request.identity`.
@AnyIdentity()
@Controller("test")
class IdempotentEchoController {
  @Post("echo")
  @UseInterceptors(IdempotencyInterceptor)
  echo(@Body() body: unknown): { body: unknown; call: number } {
    calls += 1;
    if (failNext) {
      failNext = false;
      throw new AppError("UPSTREAM_UNAVAILABLE", "upstream down");
    }
    return { body, call: calls };
  }

  @Post("accepted")
  @HttpCode(202)
  @UseInterceptors(IdempotencyInterceptor)
  accepted(): { call: number } {
    calls += 1;
    return { call: calls };
  }
}

describe("IdempotencyInterceptor on POST /v1/test/echo", () => {
  let app: TestApp;

  const post = (path: string, body: unknown, headers: Record<string, string>) =>
    fetch(`${app.url}/v1/test/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  const withKey = (key: string, extra: Parameters<typeof authHeaders>[0] = {}) => ({
    ...authHeaders(extra),
    "idempotency-key": key,
  });

  beforeAll(async () => {
    app = await startTestApp({ controllers: [IdempotentEchoController] });
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    calls = 0;
    failNext = false;
  });

  it("replays the same status and body for a repeat with the same key, handler runs once", async () => {
    const first = await post("echo", { a: 1, b: [1, 2] }, withKey("key-repeat-1"));
    expect(first.status).toBe(201);
    const firstBody = await first.json();

    // Same body with keys in another order: same request.
    const second = await post("echo", { b: [1, 2], a: 1 }, withKey("key-repeat-1"));
    expect(second.status).toBe(201);
    expect(await second.json()).toEqual(firstBody);
    expect(firstBody).toEqual({ body: { a: 1, b: [1, 2] }, call: 1 });
    expect(calls).toBe(1);
  });

  it("replays the route's @HttpCode status", async () => {
    expect((await post("accepted", {}, withKey("key-accepted-1"))).status).toBe(202);
    const replay = await post("accepted", {}, withKey("key-accepted-1"));
    expect(replay.status).toBe(202);
    expect(await replay.json()).toEqual({ call: 1 });
    expect(calls).toBe(1);
  });

  it("gives 422 IDEMPOTENCY_KEY_REUSED for another body with the same key", async () => {
    await post("echo", { a: 1 }, withKey("key-reused-1"));

    const res = await post("echo", { a: 2 }, withKey("key-reused-1"));
    expect(res.status).toBe(422);
    expect(((await res.json()) as ErrorBody).error.code).toBe("IDEMPOTENCY_KEY_REUSED");
    expect(calls).toBe(1);
  });

  it("gives 422 for the same key and body on another path", async () => {
    await post("echo", {}, withKey("key-path-1"));

    const res = await post("accepted", {}, withKey("key-path-1"));
    expect(res.status).toBe(422);
    expect(calls).toBe(1);
  });

  it("gives 409 IDEMPOTENCY_IN_PROGRESS while the key is in progress", async () => {
    const body = { a: 1 };
    await app.core.ports.idempotency.begin(
      TEST_IDENTITY.tenantId,
      "key-progress-1",
      requestHash("POST", "/v1/test/echo", body, TEST_IDENTITY.userIdHash),
    );

    const res = await post("echo", body, withKey("key-progress-1"));
    expect(res.status).toBe(409);
    expect(((await res.json()) as ErrorBody).error.code).toBe("IDEMPOTENCY_IN_PROGRESS");
    expect(calls).toBe(0);
  });

  it("frees the key when the handler throws, so a retry runs the handler again", async () => {
    failNext = true;
    const failed = await post("echo", { a: 1 }, withKey("key-retry-1"));
    expect(failed.status).toBe(503);

    const retry = await post("echo", { a: 1 }, withKey("key-retry-1"));
    expect(retry.status).toBe(201);
    expect(await retry.json()).toEqual({ body: { a: 1 }, call: 2 });
    expect(calls).toBe(2);
  });

  it("gives 422 to another user of the tenant who reuses the key", async () => {
    await post("echo", { a: 1 }, withKey("key-user-1"));
    const other = await post("echo", { a: 1 }, withKey("key-user-1", { userId: "u2" }));
    expect(other.status).toBe(422);
    expect(((await other.json()) as ErrorBody).error.code).toBe("IDEMPOTENCY_KEY_REUSED");
    expect(calls).toBe(1);
  });

  it("keeps keys of tenants apart", async () => {
    await post("echo", { a: 1 }, withKey("key-tenant-1"));
    const other = await post("echo", { a: 2 }, withKey("key-tenant-1", { tenantId: "t2" }));
    expect(other.status).toBe(201);
    expect(calls).toBe(2);
  });

  it.each([
    ["without the header", undefined],
    ["with a key shorter than 8 characters", "short"],
    ["with a key outside [A-Za-z0-9_-]", "bad key with spaces"],
    ["with a key longer than 128 characters", "k".repeat(129)],
  ])("gives 400 VALIDATION_FAILED %s", async (_case, key) => {
    const headers = key === undefined ? authHeaders() : withKey(key);
    const res = await post("echo", { a: 1 }, headers);
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error.code).toBe("VALIDATION_FAILED");
    expect(calls).toBe(0);
  });

  it("checks the API key before the idempotency key", async () => {
    const res = await post("echo", { a: 1 }, { "idempotency-key": "key-noauth-1" });
    expect(res.status).toBe(401);
    expect(calls).toBe(0);
  });
});

describe("requestHash", () => {
  it("sorts object keys at every depth and keeps array order", () => {
    expect(stableStringify({ b: 1, a: { d: [2, 1], c: null } })).toBe(
      '{"a":{"c":null,"d":[2,1]},"b":1}',
    );
    expect(requestHash("POST", "/v1/x", { b: 1, a: 2 }, "actor-1")).toBe(
      requestHash("POST", "/v1/x", { a: 2, b: 1 }, "actor-1"),
    );
  });

  it("differs by method, path, body and actor", () => {
    const base = requestHash("POST", "/v1/x", { a: 1 }, "actor-1");
    expect(requestHash("PUT", "/v1/x", { a: 1 }, "actor-1")).not.toBe(base);
    expect(requestHash("POST", "/v1/y", { a: 1 }, "actor-1")).not.toBe(base);
    expect(requestHash("POST", "/v1/x", { a: 2 }, "actor-1")).not.toBe(base);
    expect(requestHash("POST", "/v1/x", [1, 2], "actor-1")).not.toBe(
      requestHash("POST", "/v1/x", [2, 1], "actor-1"),
    );
    expect(requestHash("POST", "/v1/x", { a: 1 }, "actor-2")).not.toBe(base);
  });

  it("is sha256 of actor, method, path and stable JSON", async () => {
    const { createHash } = await import("node:crypto");
    expect(requestHash("POST", "/v1/x", { b: 1, a: 2 }, "actor-1")).toBe(
      createHash("sha256").update('actor-1\nPOST /v1/x\n{"a":2,"b":1}').digest("hex"),
    );
  });
});

describe("IdempotencyCleanup", () => {
  const fakeCore = (purgeExpired: () => Promise<number>) => {
    const logger = { info: vi.fn(), warn: vi.fn() };
    const core = { ports: { idempotency: { purgeExpired } }, logger } as unknown as Core;
    return { core, logger };
  };

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("purges at start and every hour until the module is destroyed", async () => {
    const purgeExpired = vi.fn(async () => 3);
    const { core, logger } = fakeCore(purgeExpired);
    const cleanup = new IdempotencyCleanup(core);

    cleanup.onModuleInit();
    await vi.advanceTimersByTimeAsync(0);
    expect(purgeExpired).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith({ deleted: 3 }, "expired idempotency keys deleted");

    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(purgeExpired).toHaveBeenCalledTimes(2);

    cleanup.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(3 * 3_600_000);
    expect(purgeExpired).toHaveBeenCalledTimes(2);
  });

  it("logs a failed purge and tries again at the next hour", async () => {
    const purgeExpired = vi
      .fn<() => Promise<number>>()
      .mockRejectedValueOnce(new Error("db down"))
      .mockResolvedValue(0);
    const { core, logger } = fakeCore(purgeExpired);
    const cleanup = new IdempotencyCleanup(core);

    cleanup.onModuleInit();
    await vi.advanceTimersByTimeAsync(0);
    expect(logger.warn).toHaveBeenCalledWith(
      { err: expect.any(Error) },
      "idempotency cleanup failed",
    );

    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(purgeExpired).toHaveBeenCalledTimes(2);
    cleanup.onModuleDestroy();
  });
});
