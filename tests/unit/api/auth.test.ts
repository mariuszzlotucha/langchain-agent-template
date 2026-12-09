import "reflect-metadata";
import { Controller, Get } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Public } from "../../../src/api/common/auth/access.decorator.js";
import { CurrentIdentity } from "../../../src/api/common/auth/current-identity.decorator.js";
import { type Identity, MAX_ROLES } from "../../../src/domain/identity.js";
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
    ["a Bearer header without a key", { ...authHeaders(), authorization: "Bearer " }],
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
    ["a missing x-user-id", without("x-user-id")],
    ["a trailing comma in x-user-roles", { ...authHeaders(), "x-user-roles": "support:agent," }],
    ["a role outside the role pattern", authHeaders({ roles: ["Support:Agent"] })],
    [
      "more than MAX_ROLES roles in x-user-roles",
      authHeaders({ roles: Array.from({ length: MAX_ROLES + 1 }, () => "support:agent") }),
    ],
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

  it("accepts the Bearer scheme in any letter case", async () => {
    const res = await me({ ...authHeaders(), authorization: `bearer ${API_KEY}` });
    expect(res.status).toBe(200);
  });

  it("trims spaces around roles", async () => {
    const res = await me({ ...authHeaders(), "x-user-roles": " support:agent , refund:approve " });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { roles: string[] }).roles).toEqual([
      "support:agent",
      "refund:approve",
    ]);
  });

  it("answers empty roles when x-user-roles is empty", async () => {
    const res = await me({ ...authHeaders(), "x-user-roles": "" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { roles: string[] }).roles).toEqual([]);
  });

  it("answers empty roles when x-user-roles is missing", async () => {
    const res = await me(authHeaders({ roles: [] }));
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

  it("answers 404 NOT_FOUND for an unknown route without headers", async () => {
    const res = await fetch(`${app.url}/v1/nope`);
    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorBody).error.code).toBe("NOT_FOUND");
  });
});

@Public()
@Controller("public-identity-test")
class PublicIdentityTestController {
  @Get()
  read(@CurrentIdentity() identity: Identity): Identity {
    return identity;
  }
}

describe("CurrentIdentity on a @Public() route", () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await startTestApp({ controllers: [PublicIdentityTestController] });
  });

  afterAll(async () => {
    await app?.close();
  });

  it("answers 500 INTERNAL instead of passing undefined", async () => {
    const res = await fetch(`${app.url}/v1/public-identity-test`, { headers: authHeaders() });
    expect(res.status).toBe(500);
    expect(((await res.json()) as ErrorBody).error.code).toBe("INTERNAL");
  });
});
