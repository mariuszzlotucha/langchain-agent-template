import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestApp, type TestApp } from "../../support/http-app.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type ErrorBody = { error: { code: string; message: string; requestId: string } };

async function readError(res: Response): Promise<ErrorBody> {
  return (await res.json()) as ErrorBody;
}

describe("HTTP errors and request id", () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await startTestApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  it("unknown path is 404 NOT_FOUND with requestId equal to the header", async () => {
    const res = await fetch(`${app.url}/v1/does-not-exist`);
    expect(res.status).toBe(404);
    const body = await readError(res);
    expect(body.error.code).toBe("NOT_FOUND");
    expect(body.error.message).toBe("Not found");
    const header = res.headers.get("x-request-id");
    expect(header).toMatch(UUID);
    expect(body.error.requestId).toBe(header);
  });

  it("keeps a valid incoming x-request-id", async () => {
    const res = await fetch(`${app.url}/v1/does-not-exist`, {
      headers: { "x-request-id": "abcdefgh123" },
    });
    expect(res.headers.get("x-request-id")).toBe("abcdefgh123");
    expect((await readError(res)).error.requestId).toBe("abcdefgh123");
  });

  it.each(["bad id!", "short"])("replaces invalid x-request-id %j with a UUID", async (id) => {
    const res = await fetch(`${app.url}/v1/does-not-exist`, { headers: { "x-request-id": id } });
    const header = res.headers.get("x-request-id");
    expect(header).toMatch(UUID);
    expect((await readError(res)).error.requestId).toBe(header);
  });

  it("assigns a UUID when the header is missing, also on a success", async () => {
    const res = await fetch(`${app.url}/v1/health`);
    expect(res.headers.get("x-request-id")).toMatch(UUID);
    const missing = await fetch(`${app.url}/v1/does-not-exist`);
    const header = missing.headers.get("x-request-id");
    expect(header).toMatch(UUID);
    expect((await readError(missing)).error.requestId).toBe(header);
  });

  // The two body-parser cases POST to a GET route on purpose: the global JSON parser
  // rejects the body before routing, so any path works. A regression shows up as 404.
  it("JSON body over 64 KB is 413 PAYLOAD_TOO_LARGE", async () => {
    const res = await fetch(`${app.url}/v1/health`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data: "x".repeat(70 * 1024) }),
    });
    expect(res.status).toBe(413);
    const body = await readError(res);
    expect(body.error.code).toBe("PAYLOAD_TOO_LARGE");
    const header = res.headers.get("x-request-id");
    expect(header).toMatch(UUID);
    expect(body.error.requestId).toBe(header);
  });

  it("malformed JSON is 400 VALIDATION_FAILED without parser text", async () => {
    const res = await fetch(`${app.url}/v1/health`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{bad",
    });
    expect(res.status).toBe(400);
    const text = await res.text();
    const body = JSON.parse(text) as ErrorBody;
    expect(body.error.code).toBe("VALIDATION_FAILED");
    expect(body.error.message).toBe("Invalid input");
    expect(body.error.requestId).toBe(res.headers.get("x-request-id"));
    expect(text).not.toMatch(/position|Unexpected|token|\{bad/i);
  });
});
