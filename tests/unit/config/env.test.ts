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
      80,
    ]);
  });

  it('parses "false" as false', () =>
    expect(loadEnv({ ...base, LANGSMITH_TRACING: "false" }).LANGSMITH_TRACING).toBe(false));

  it("requires LANGSMITH_API_KEY when tracing", () =>
    expect(() => loadEnv({ ...base, LANGSMITH_TRACING: "true" })).toThrow(/LANGSMITH_API_KEY/));

  describe.each(["LANGSMITH_TRACING_V2", "LANGCHAIN_TRACING_V2", "LANGCHAIN_TRACING"])(
    "tracing alias %s",
    (alias) => {
      it("rejects true while LANGSMITH_TRACING is not true", () =>
        expect(() => loadEnv({ ...base, [alias]: "true" })).toThrow(
          new RegExp(`${alias}: .*LANGSMITH_TRACING`),
        ));

      it("accepts true together with LANGSMITH_TRACING=true", () =>
        expect(
          loadEnv({ ...base, [alias]: "true", LANGSMITH_TRACING: "true", LANGSMITH_API_KEY: "k" })
            .LANGSMITH_TRACING,
        ).toBe(true));

      it("accepts false and keeps the alias out of Env", () =>
        expect(loadEnv({ ...base, [alias]: "false" })).not.toHaveProperty(alias));
    },
  );

  it("sees the tracing aliases as false in tests", () => {
    for (const name of [
      "LANGSMITH_TRACING_V2",
      "LANGCHAIN_TRACING_V2",
      "LANGSMITH_TRACING",
      "LANGCHAIN_TRACING",
    ]) {
      expect(process.env[name]).toBe("false");
    }
  });

  it("requires OPENAI_API_KEY outside test", () =>
    expect(() => loadEnv({ ...base, NODE_ENV: "development", OPENAI_API_KEY: "" })).toThrow(
      /OPENAI_API_KEY/,
    ));

  it("rejects MODEL without provider prefix", () =>
    expect(() => loadEnv({ ...base, MODEL: "gpt-4.1" })).toThrow(/MODEL/));

  it("defaults SEED_TENANT_ID to t1", () => expect(loadEnv(base).SEED_TENANT_ID).toBe("t1"));

  it("rejects SEED_TENANT_ID that is not an id segment", () =>
    expect(() => loadEnv({ ...base, SEED_TENANT_ID: "a b" })).toThrow(/SEED_TENANT_ID/));

  describe("index version", () => {
    it("defaults INDEX_VERSION to v1", () => expect(loadEnv(base).INDEX_VERSION).toBe("v1"));
    it("accepts a version of lowercase letters, digits and _", () =>
      expect(loadEnv({ ...base, INDEX_VERSION: "v2_small" }).INDEX_VERSION).toBe("v2_small"));
    it.each(["V1", "v-1", "v 1", "a".repeat(41)])("rejects INDEX_VERSION %j", (value) =>
      expect(() => loadEnv({ ...base, INDEX_VERSION: value })).toThrow(/INDEX_VERSION/),
    );
    it("rejects EMBEDDING_DIMENSIONS above the HNSW limit of 2000", () =>
      expect(() => loadEnv({ ...base, EMBEDDING_DIMENSIONS: "3072" })).toThrow(
        /EMBEDDING_DIMENSIONS: must be <= 2000 .*HNSW/,
      ));
    it("accepts EMBEDDING_DIMENSIONS of 2000", () =>
      expect(loadEnv({ ...base, EMBEDDING_DIMENSIONS: "2000" }).EMBEDDING_DIMENSIONS).toBe(2000));
  });

  it.each(["REFUND_AUTO_APPROVE_LIMIT_MINOR", "REFUND_MAX_AMOUNT_MINOR"])(
    "rejects %s above the Postgres integer limit",
    (name) =>
      expect(() =>
        loadEnv({
          ...base,
          REFUND_AUTO_APPROVE_LIMIT_MINOR: "2147483648",
          REFUND_MAX_AMOUNT_MINOR: "2147483648",
          [name]: "2147483648",
        }),
      ).toThrow(new RegExp(`${name}: must be <= 2147483647 \\(Postgres integer column\\)`)),
  );

  it("accepts refund limits equal to the Postgres integer limit", () => {
    const env = loadEnv({
      ...base,
      REFUND_AUTO_APPROVE_LIMIT_MINOR: "2147483647",
      REFUND_MAX_AMOUNT_MINOR: "2147483647",
    });
    expect([env.REFUND_AUTO_APPROVE_LIMIT_MINOR, env.REFUND_MAX_AMOUNT_MINOR]).toEqual([
      2147483647, 2147483647,
    ]);
  });

  it("defaults APPROVAL_TTL_HOURS to 168", () =>
    expect(loadEnv(base).APPROVAL_TTL_HOURS).toBe(168));

  it.each([
    ["0", /APPROVAL_TTL_HOURS: must be >= 1/],
    ["8761", /APPROVAL_TTL_HOURS: must be <= 8760/],
  ])("rejects APPROVAL_TTL_HOURS=%s", (value, message) =>
    expect(() => loadEnv({ ...base, APPROVAL_TTL_HOURS: value })).toThrow(message),
  );

  it("defaults RATE_LIMIT_PER_MINUTE to 20", () =>
    expect(loadEnv(base).RATE_LIMIT_PER_MINUTE).toBe(20));

  it.each([
    ["0", /RATE_LIMIT_PER_MINUTE: must be >= 1/],
    ["10001", /RATE_LIMIT_PER_MINUTE: must be <= 10000/],
  ])("rejects RATE_LIMIT_PER_MINUTE=%s", (value, message) =>
    expect(() => loadEnv({ ...base, RATE_LIMIT_PER_MINUTE: value })).toThrow(message),
  );

  describe("model circuit", () => {
    it("defaults CIRCUIT_FAILURE_THRESHOLD to 3 and CIRCUIT_OPEN_MS to 30000", () => {
      // testEnvSource() sets the threshold to 20, so the default needs a source without it.
      const env = loadEnv({ ...base, CIRCUIT_FAILURE_THRESHOLD: undefined });
      expect([env.CIRCUIT_FAILURE_THRESHOLD, env.CIRCUIT_OPEN_MS]).toEqual([3, 30000]);
    });

    it.each([
      ["CIRCUIT_FAILURE_THRESHOLD", "0", /CIRCUIT_FAILURE_THRESHOLD: must be >= 1/],
      ["CIRCUIT_FAILURE_THRESHOLD", "21", /CIRCUIT_FAILURE_THRESHOLD: must be <= 20/],
      ["CIRCUIT_OPEN_MS", "999", /CIRCUIT_OPEN_MS: must be >= 1000/],
    ])("rejects %s=%s", (name, value, message) =>
      expect(() => loadEnv({ ...base, [name]: value })).toThrow(message),
    );
  });

  describe("run token budget", () => {
    it("defaults RUN_TOKEN_BUDGET to 60000", () =>
      expect(loadEnv(base).RUN_TOKEN_BUDGET).toBe(60000));

    it.each(["1000", "1000000"])("accepts RUN_TOKEN_BUDGET=%s", (value) =>
      expect(loadEnv({ ...base, RUN_TOKEN_BUDGET: value }).RUN_TOKEN_BUDGET).toBe(Number(value)),
    );

    it.each([
      ["999", /RUN_TOKEN_BUDGET: must be >= 1000/],
      ["1000001", /RUN_TOKEN_BUDGET: must be <= 1000000/],
      ["1000.5", /RUN_TOKEN_BUDGET: must be an integer/],
    ])("rejects RUN_TOKEN_BUDGET=%s", (value, message) =>
      expect(() => loadEnv({ ...base, RUN_TOKEN_BUDGET: value })).toThrow(message),
    );
  });

  describe("tenant daily token budget", () => {
    it("defaults TENANT_DAILY_TOKEN_BUDGET to 0 (off)", () =>
      expect(loadEnv(base).TENANT_DAILY_TOKEN_BUDGET).toBe(0));

    it.each(["0", "1", "5000000000"])("accepts TENANT_DAILY_TOKEN_BUDGET=%s", (value) =>
      expect(loadEnv({ ...base, TENANT_DAILY_TOKEN_BUDGET: value }).TENANT_DAILY_TOKEN_BUDGET).toBe(
        Number(value),
      ),
    );

    it.each([
      ["-1", /TENANT_DAILY_TOKEN_BUDGET: must be >= 0/],
      ["100.5", /TENANT_DAILY_TOKEN_BUDGET: must be an integer/],
    ])("rejects TENANT_DAILY_TOKEN_BUDGET=%s", (value, message) =>
      expect(() => loadEnv({ ...base, TENANT_DAILY_TOKEN_BUDGET: value })).toThrow(message),
    );
  });

  it("rejects auto-approve limit above max", () =>
    expect(() =>
      loadEnv({ ...base, REFUND_AUTO_APPROVE_LIMIT_MINOR: "5", REFUND_MAX_AMOUNT_MINOR: "4" }),
    ).toThrow(/REFUND_AUTO_APPROVE_LIMIT_MINOR/));

  describe("triage escalation", () => {
    it("defaults to refund and high,urgent", () => {
      const env = loadEnv(base);
      expect(env.TRIAGE_ESCALATE_CATEGORIES).toEqual(["refund"]);
      expect(env.TRIAGE_ESCALATE_PRIORITIES).toEqual(["high", "urgent"]);
    });

    it("takes the default for an empty string", () =>
      expect(
        loadEnv({ ...base, TRIAGE_ESCALATE_CATEGORIES: "" }).TRIAGE_ESCALATE_CATEGORIES,
      ).toEqual(["refund"]));

    it("turns escalation by category or priority off with none", () => {
      const env = loadEnv({
        ...base,
        TRIAGE_ESCALATE_CATEGORIES: "none",
        TRIAGE_ESCALATE_PRIORITIES: " none ",
      });
      expect(env.TRIAGE_ESCALATE_CATEGORIES).toEqual([]);
      expect(env.TRIAGE_ESCALATE_PRIORITIES).toEqual([]);
    });

    it("rejects none mixed with values", () =>
      expect(() => loadEnv({ ...base, TRIAGE_ESCALATE_CATEGORIES: "none,refund" })).toThrow(
        /TRIAGE_ESCALATE_CATEGORIES/,
      ));

    it("parses a list, trims items and drops repeats", () =>
      expect(
        loadEnv({ ...base, TRIAGE_ESCALATE_CATEGORIES: "refund, billing,refund" })
          .TRIAGE_ESCALATE_CATEGORIES,
      ).toEqual(["refund", "billing"]));

    it("rejects an unknown category without echoing it", () => {
      let error: unknown;
      try {
        loadEnv({ ...base, TRIAGE_ESCALATE_CATEGORIES: "refund,secret_value" });
      } catch (caught: unknown) {
        error = caught;
      }
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).issues).toEqual([
        "TRIAGE_ESCALATE_CATEGORIES: must be none or a comma-separated list of billing, technical, refund, other",
      ]);
      expect((error as ConfigError).message).not.toContain("secret_value");
    });

    it("rejects an unknown priority", () =>
      expect(() => loadEnv({ ...base, TRIAGE_ESCALATE_PRIORITIES: "high,critical" })).toThrow(
        /TRIAGE_ESCALATE_PRIORITIES/,
      ));
  });

  describe("CORS allowed origins", () => {
    it("defaults CORS_ALLOWED_ORIGINS to an empty list", () =>
      expect(loadEnv(base).CORS_ALLOWED_ORIGINS).toEqual([]));

    it("takes the empty list for an empty string", () =>
      expect(loadEnv({ ...base, CORS_ALLOWED_ORIGINS: "" }).CORS_ALLOWED_ORIGINS).toEqual([]));

    it("parses a list, trims items and drops repeats", () =>
      expect(
        loadEnv({
          ...base,
          CORS_ALLOWED_ORIGINS:
            " https://app.example.com , http://localhost:5173,https://app.example.com",
        }).CORS_ALLOWED_ORIGINS,
      ).toEqual(["https://app.example.com", "http://localhost:5173"]));

    it.each([
      ["the wildcard", "*"],
      ["null", "null"],
      ["an origin with a path", "https://secret-host.example/app"],
      ["an origin with a trailing slash", "https://secret-host.example/"],
      ["an origin with a query", "https://secret-host.example?a=1"],
      ["an origin with credentials", "https://user:secret-pass@secret-host.example"],
      ["the ftp: scheme", "ftp://secret-host.example"],
      ["a text without a scheme", "secret-host.example"],
      ["a wrong item next to a good one", "https://app.example.com,secret-host.example"],
      ["a wildcard subdomain", "https://*.secret-host.example"],
      ["a host in upper case", "https://SECRET-HOST.example"],
      ["an explicit default port", "https://secret-host.example:443"],
      ["a trailing comma", "https://app.example.com,"],
    ])("rejects %s without echoing it", (_label, value) => {
      let error: unknown;
      try {
        loadEnv({ ...base, CORS_ALLOWED_ORIGINS: value });
      } catch (caught: unknown) {
        error = caught;
      }
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).issues).toEqual([
        "CORS_ALLOWED_ORIGINS: must be a comma-separated list of origins such as https://app.example.com or http://localhost:5173: scheme http or https, host and optional port, without a path, trailing slash, query or credentials; * and null are not allowed",
      ]);
      // The message names `*` and `null` as not allowed; nothing else of the input is in it.
      expect((error as ConfigError).message.toLowerCase()).not.toContain("secret");
    });
  });

  describe("persistence", () => {
    it("defaults to postgres with a 15000 ms statement timeout", () => {
      const env = loadEnv({ ...base, PERSISTENCE: undefined });
      expect([env.PERSISTENCE, env.DB_STATEMENT_TIMEOUT_MS]).toEqual(["postgres", 15000]);
    });

    it("rejects DB_STATEMENT_TIMEOUT_MS below 100", () =>
      expect(() => loadEnv({ ...base, DB_STATEMENT_TIMEOUT_MS: "50" })).toThrow(
        /DB_STATEMENT_TIMEOUT_MS: must be >= 100/,
      ));

    it("requires DATABASE_URL with postgres", () =>
      expect(() => loadEnv({ ...base, PERSISTENCE: "postgres", DATABASE_URL: undefined })).toThrow(
        /DATABASE_URL: is required when PERSISTENCE is postgres/,
      ));

    it("rejects memory in production", () =>
      expect(() => loadEnv({ ...base, NODE_ENV: "production", PERSISTENCE: "memory" })).toThrow(
        /PERSISTENCE: must be postgres in production/,
      ));

    it("accepts memory without DATABASE_URL in development", () => {
      const env = loadEnv({
        ...base,
        NODE_ENV: "development",
        PERSISTENCE: "memory",
        DATABASE_URL: undefined,
      });
      expect(env.PERSISTENCE).toBe("memory");
      expect(env.DATABASE_URL).toBeUndefined();
    });
  });

  describe("provider keys", () => {
    const dev = { ...base, NODE_ENV: "development" };

    /** Issues of the ConfigError thrown by loadEnv, or [] when it passes. */
    const issuesOf = (source: Record<string, string | undefined>): readonly string[] => {
      try {
        loadEnv(source);
        return [];
      } catch (e) {
        if (e instanceof ConfigError) return e.issues;
        throw e;
      }
    };

    it("accepts openrouter-only config without OPENAI_API_KEY", () => {
      const env = loadEnv({
        ...dev,
        MODEL: "openrouter:anthropic/claude-sonnet-4.5",
        EMBEDDING_MODEL: "openrouter:openai/text-embedding-3-small",
        OPENROUTER_API_KEY: "or-test-key",
        OPENAI_API_KEY: undefined,
      });
      expect(env.MODEL).toBe("openrouter:anthropic/claude-sonnet-4.5");
    });

    it("requires ANTHROPIC_API_KEY when MODEL uses anthropic", () => {
      const source = { ...dev, MODEL: "anthropic:claude-sonnet-4-5" };
      expect(() => loadEnv(source)).toThrow(ConfigError);
      expect(issuesOf(source)).toContain("ANTHROPIC_API_KEY: is required for provider anthropic");
    });

    it("requires ANTHROPIC_API_KEY when only FALLBACK_MODEL uses anthropic", () => {
      // FALLBACK_TIMEOUT_MS fits the fallback's attempts in the default RUN_TIMEOUT_MS.
      const source = {
        ...dev,
        FALLBACK_MODEL: "anthropic:claude-sonnet-4-5",
        FALLBACK_TIMEOUT_MS: "8000",
      };
      expect(issuesOf(source)).toContain("ANTHROPIC_API_KEY: is required for provider anthropic");
      expect(issuesOf({ ...source, ANTHROPIC_API_KEY: "ak-test-key" })).toEqual([]);
    });

    it("rejects EMBEDDING_MODEL from a provider without embeddings", () =>
      expect(
        issuesOf({ ...dev, EMBEDDING_MODEL: "anthropic:x", ANTHROPIC_API_KEY: "ak-test-key" }),
      ).toContainEqual(expect.stringMatching(/^EMBEDDING_MODEL: provider has no embeddings/)));

    it.each([
      ["empty", ""],
      ["missing", undefined],
    ])("requires MODEL when %s (no default)", (_label, value) =>
      expect(issuesOf({ ...dev, MODEL: value })).toContain("MODEL: is required"),
    );

    it("rejects an unknown provider in SUMMARY_MODEL", () =>
      expect(issuesOf({ ...dev, SUMMARY_MODEL: "foo:bar" })).toContainEqual(
        expect.stringMatching(/^SUMMARY_MODEL: has unknown provider/),
      ));

    it("empty SUMMARY_MODEL and JUDGE_MODEL take MODEL", () => {
      const env = loadEnv({ ...dev, SUMMARY_MODEL: "", JUDGE_MODEL: "" });
      expect([env.SUMMARY_MODEL, env.JUDGE_MODEL]).toEqual([env.MODEL, env.MODEL]);
    });
  });

  describe("model roles", () => {
    it("applies per-role max tokens defaults", () => {
      const env = loadEnv(base);
      expect([
        env.MODEL_MAX_TOKENS,
        env.SUMMARY_MAX_TOKENS,
        env.FALLBACK_MAX_TOKENS,
        env.JUDGE_MAX_TOKENS,
      ]).toEqual([1024, 512, 1024, 1024]);
    });

    it("empty role timeouts take MODEL_TIMEOUT_MS", () => {
      const env = loadEnv({
        ...base,
        MODEL_TIMEOUT_MS: "45000",
        // 3 attempts of 45 s do not fit the default 120 s run.
        RUN_TIMEOUT_MS: "150000",
        SUMMARY_TIMEOUT_MS: "",
        FALLBACK_TIMEOUT_MS: "",
        JUDGE_TIMEOUT_MS: "",
      });
      expect([env.SUMMARY_TIMEOUT_MS, env.FALLBACK_TIMEOUT_MS, env.JUDGE_TIMEOUT_MS]).toEqual([
        45000, 45000, 45000,
      ]);
    });

    it("keeps a role timeout when set", () =>
      expect(loadEnv({ ...base, SUMMARY_TIMEOUT_MS: "5000" }).SUMMARY_TIMEOUT_MS).toBe(5000));

    it("rejects MODEL_MAX_TOKENS=0", () =>
      expect(() => loadEnv({ ...base, MODEL_MAX_TOKENS: "0" })).toThrow(/MODEL_MAX_TOKENS/));

    it("rejects MAX_TOKENS above 64000 and role timeout below 1000", () => {
      expect(() => loadEnv({ ...base, JUDGE_MAX_TOKENS: "64001" })).toThrow(/JUDGE_MAX_TOKENS/);
      expect(() => loadEnv({ ...base, FALLBACK_TIMEOUT_MS: "999" })).toThrow(/FALLBACK_TIMEOUT_MS/);
    });
  });

  describe("model call time budget", () => {
    it("defaults MODEL_TIMEOUT_MS to 30000 and accepts the default times", () => {
      const env = loadEnv(base);
      expect([env.MODEL_TIMEOUT_MS, env.RUN_TIMEOUT_MS]).toEqual([30000, 120000]);
    });

    it("rejects MODEL_TIMEOUT_MS=60000 with RUN_TIMEOUT_MS=120000, naming both numbers and variables", () => {
      const error = (() => {
        try {
          loadEnv({ ...base, MODEL_TIMEOUT_MS: "60000", RUN_TIMEOUT_MS: "120000" });
        } catch (e) {
          return e;
        }
        return undefined;
      })();
      expect(error).toBeInstanceOf(ConfigError);
      const [issue] = (error as ConfigError).issues;
      // 3 × 60000 + 625 + 1250 (waits with +25% jitter).
      expect(issue).toMatch(/^MODEL_TIMEOUT_MS: .*181875 ms.*RUN_TIMEOUT_MS 120000/);
      expect(issue).toContain("FALLBACK_TIMEOUT_MS");
    });

    it("counts the fallback model's attempts: FALLBACK_TIMEOUT_MS=30000 fails, 8000 passes", () => {
      const withFallback = { ...base, FALLBACK_MODEL: "openai:gpt-4.1" };
      expect(() => loadEnv({ ...withFallback, FALLBACK_TIMEOUT_MS: "30000" })).toThrow(
        /MODEL_TIMEOUT_MS: .*RUN_TIMEOUT_MS/,
      );
      expect(loadEnv({ ...withFallback, FALLBACK_TIMEOUT_MS: "8000" }).FALLBACK_TIMEOUT_MS).toBe(
        8000,
      );
    });

    it("counts an unset FALLBACK_TIMEOUT_MS as MODEL_TIMEOUT_MS", () =>
      expect(() => loadEnv({ ...base, FALLBACK_MODEL: "openai:gpt-4.1" })).toThrow(
        /RUN_TIMEOUT_MS/,
      ));
  });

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

  it("prints list variables comma-separated", () =>
    expect(buildStartupSummary(loadEnv(base)).TRIAGE_ESCALATE_PRIORITIES).toBe("high,urgent"));

  it("prints CORS_ALLOWED_ORIGINS comma-separated, and empty without origins", () => {
    expect(buildStartupSummary(loadEnv(base)).CORS_ALLOWED_ORIGINS).toBe("");
    const origins = "https://app.example.com,http://localhost:5173";
    expect(
      buildStartupSummary(loadEnv({ ...base, CORS_ALLOWED_ORIGINS: origins })).CORS_ALLOWED_ORIGINS,
    ).toBe(origins);
  });

  it("drops a query that carries a password", () => {
    const url = "postgresql://localhost:5432/agent?sslmode=require";
    expect(buildStartupSummary(loadEnv({ ...base, DATABASE_URL: url })).DATABASE_URL).toBe(url);
    const withKeyPassword = `${url}&sslpassword=TOPSECRET`;
    expect(
      buildStartupSummary(loadEnv({ ...base, DATABASE_URL: withKeyPassword })).DATABASE_URL,
    ).toBe("postgresql://localhost:5432/agent");
  });

  it("shows an unset DATABASE_URL as none", () =>
    expect(buildStartupSummary(loadEnv({ ...base, DATABASE_URL: undefined })).DATABASE_URL).toBe(
      "none",
    ));

  it("leaves the tracing aliases out, because Env does not carry their values", () => {
    const s = buildStartupSummary(loadEnv(base));
    for (const alias of ["LANGSMITH_TRACING_V2", "LANGCHAIN_TRACING_V2", "LANGCHAIN_TRACING"]) {
      expect(s).not.toHaveProperty(alias);
    }
    expect(s.LANGSMITH_TRACING).toBe(false);
  });
});

describe("testEnv", () => {
  it("accepts an explicit undefined override for an optional variable", () =>
    expect(testEnv({ FALLBACK_MODEL: undefined }).FALLBACK_MODEL).toBeUndefined());

  it("sets CIRCUIT_FAILURE_THRESHOLD to 20, so failed model calls of a shared app do not open the circuit", () =>
    expect(testEnv().CIRCUIT_FAILURE_THRESHOLD).toBe(20));
});
