import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hmacId } from "../../../src/observability/redact.js";
import { authHeaders } from "../../support/auth-headers.js";
import { startTestApp, type TestApp } from "../../support/http-app.js";
import { testEnv } from "../../support/test-env.js";

type ErrorBody = { error: { code: string; message: string; requestId: string } };

const { API_KEY, REDACTION_HMAC_SECRET } = testEnv();

/** Same length as the real key, different value. */
const WRONG_KEY_SAME_LENGTH = "x".repeat(API_KEY.length);

/** Default valid headers without one header. */
function without(name: string): Record<string, string> {
  const { [name]: _removed, ...rest } = authHeaders();
  return rest;
}

describe("API key identity guard on GET /v1/me", () => {
  let app: TestApp;

  const me = (headers: Record<string, string>) => fetch(`${app.url}/v1/me`, { headers });

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  it.each([
    ["a missing authorization header", without("authorization")],
    ["a wrong key of the same length", authHeaders({ apiKey: WRONG_KEY_SAME_LENGTH })],
    ["a key of another length", authHeaders({ apiKey: `${API_KEY}extra` })],
    ["a scheme other than Bearer", { ...authHeaders(), authorization: `Basic ${API_KEY}` }],
  ])("rejects %s with the same 401 UNAUTHENTICATED", async (_, headers) => {
    const res = await me(headers);
    expect(res.status).toBe(401);
    const body = (await res.json()) as ErrorBody;
    expect(body.error.code).toBe("UNAUTHENTICATED");
    expect(body.error.message).toBe("Unauthenticated");
  });

  it.each([
    ["an x-user-id outside the id pattern", authHeaders({ userId: "a:b" })],
    ["a missing x-tenant-id", without("x-tenant-id")],
    ["a role outside the role pattern", authHeaders({ roles: ["Support:Agent"] })],
  ])("rejects %s with 401 UNAUTHENTICATED", async (_, headers) => {
    const res = await me(headers);
    expect(res.status).toBe(401);
    const body = (await res.json()) as ErrorBody;
    expect(body.error.code).toBe("UNAUTHENTICATED");
    expect(body.error.message).toBe("Unauthenticated");
  });

  it("answers 200 with tenantId, the HMAC of the user id and the roles", async () => {
    const res = await me(authHeaders({ roles: ["support:agent", "refund:approve"] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      tenantId: "t1",
      userIdHash: hmacId("u1", REDACTION_HMAC_SECRET),
      roles: ["support:agent", "refund:approve"],
    });
  });

  it("answers empty roles when x-user-roles is missing", async () => {
    const res = await me(authHeaders());
    expect(res.status).toBe(200);
    expect(((await res.json()) as { roles: string[] }).roles).toEqual([]);
  });

  it("never returns the raw user id", async () => {
    const userId = "user-raw-42";
    const res = await me(authHeaders({ userId }));
    expect(res.status).toBe(200);
    const text = await res.text();
    const body = JSON.parse(text) as Record<string, unknown>;
    expect(body).not.toHaveProperty("userId");
    expect(body.userIdHash).toBe(hmacId(userId, REDACTION_HMAC_SECRET));
    expect(text).not.toContain(userId);
  });

  it.each(["/v1/health", "/v1/ready"])("%s stays public without headers", async (path) => {
    const res = await fetch(`${app.url}${path}`);
    expect(res.status).toBe(200);
  });
});
