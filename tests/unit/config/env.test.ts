import { describe, expect, it } from "vitest";
import { ConfigError, loadEnv } from "../../../src/config/env.js";
import { buildStartupSummary } from "../../../src/config/startup-summary.js";
import { testEnv, testEnvSource } from "../../support/test-env.js";

const base = testEnvSource();

describe("loadEnv", () => {
  it("applies defaults", () => {
    const env = loadEnv(base);
    expect([env.PORT, env.MODEL, env.LANGSMITH_TRACING, env.RECURSION_LIMIT]).toEqual([
      3000,
      "openai:gpt-4.1-mini",
      false,
      25,
    ]);
  });

  it('parses "false" as false', () =>
    expect(loadEnv({ ...base, LANGSMITH_TRACING: "false" }).LANGSMITH_TRACING).toBe(false));

  it("requires LANGSMITH_API_KEY when tracing", () =>
    expect(() => loadEnv({ ...base, LANGSMITH_TRACING: "true" })).toThrow(/LANGSMITH_API_KEY/));

  it("requires OPENAI_API_KEY outside test", () =>
    expect(() => loadEnv({ ...base, NODE_ENV: "development", OPENAI_API_KEY: "" })).toThrow(
      /OPENAI_API_KEY/,
    ));

  it("rejects MODEL without provider prefix", () =>
    expect(() => loadEnv({ ...base, MODEL: "gpt-4.1" })).toThrow(/MODEL/));

  it("rejects auto-approve limit above max", () =>
    expect(() =>
      loadEnv({ ...base, REFUND_AUTO_APPROVE_LIMIT_MINOR: "5", REFUND_MAX_AMOUNT_MINOR: "4" }),
    ).toThrow(/REFUND_AUTO_APPROVE_LIMIT_MINOR/));

  it("never echoes values in errors", () => {
    expect(() => loadEnv({ ...base, API_KEY: "short-secret-value" })).toThrow(ConfigError);
    try {
      loadEnv({ ...base, API_KEY: "short-secret-value" });
    } catch (e) {
      expect(String(e)).not.toContain("short-secret-value");
    }
  });
});

describe("buildStartupSummary", () => {
  it("summary masks secrets and DB credentials", () => {
    const s = buildStartupSummary(loadEnv(base));
    expect(s.OPENAI_API_KEY).toBe("set");
    expect(s.DATABASE_URL).toBe("postgresql://***@localhost:5432/agent");
    expect(JSON.stringify(s)).not.toContain(base.API_KEY);
  });

  it("drops a query that carries a password", () => {
    const url = "postgresql://localhost:5432/agent?sslmode=require";
    expect(buildStartupSummary(loadEnv({ ...base, DATABASE_URL: url })).DATABASE_URL).toBe(url);
    const withKeyPassword = `${url}&sslpassword=TOPSECRET`;
    expect(
      buildStartupSummary(loadEnv({ ...base, DATABASE_URL: withKeyPassword })).DATABASE_URL,
    ).toBe("postgresql://localhost:5432/agent");
  });
});

describe("testEnv", () => {
  it("accepts an explicit undefined override for an optional variable", () =>
    expect(testEnv({ FALLBACK_MODEL: undefined }).FALLBACK_MODEL).toBeUndefined());
});
