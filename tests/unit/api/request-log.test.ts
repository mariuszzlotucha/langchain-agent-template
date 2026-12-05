import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createLogger } from "../../../src/observability/logger.js";
import { authHeaders } from "../../support/auth-headers.js";
import { startTestApp, type TestApp } from "../../support/http-app.js";

// Own file: nestjs-pino keeps the pino-http setup of the first app started in a module graph,
// so a second app in the same file would log through the first app's logger.
describe("HTTP request log", () => {
  const lines: string[] = [];
  let app: TestApp;

  beforeAll(async () => {
    const logger = createLogger(
      { LOG_LEVEL: "info" },
      { write: (line: string) => lines.push(line) },
    );
    app = await startTestApp({ core: { logger } });
  });

  afterAll(async () => {
    await app?.close();
  });

  it("does not contain the raw x-user-id", async () => {
    const userId = "user-raw-log-42";
    const res = await fetch(`${app.url}/v1/me`, { headers: authHeaders({ userId }) });
    expect(res.status).toBe(200);
    // pino-http writes the line on response finish, which can come after fetch resolves.
    await vi.waitFor(
      () => expect(lines.some((line) => line.includes("request completed"))).toBe(true),
      { timeout: 5000 },
    );
    const requestLogs = lines.filter((line) => line.includes('"/v1/me"'));
    expect(requestLogs.length).toBeGreaterThan(0);
    for (const line of requestLogs) expect(line).not.toContain(userId);
  });
});
