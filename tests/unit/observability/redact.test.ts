import { describe, expect, it } from "vitest";
import {
  describeErrorForLog,
  describeInvalidArgumentsForLog,
  hmacId,
  MAX_REDACT_CHARS,
  PII_PATTERNS,
  redactText,
} from "../../../src/observability/redact.js";

describe("redactText", () => {
  it("redacts PII", () =>
    expect(
      redactText("Pisz na jan.kowalski@example.com lub +48 600 700 800, karta 4111 1111 1111 1111"),
    ).toBe("Pisz na [EMAIL] lub [PHONE], karta [CARD]"));

  it("redacts PL IBAN before card numbers", () =>
    expect(redactText("PL61 1090 1014 0000 0712 1981 2874")).toBe("[IBAN]"));

  it.each([
    ["pl61 1090 1014 0000 0712 1981 2874", "[IBAN]"],
    ["PL61-1090-1014-0000-0712-1981-2874", "[IBAN]"],
    ["NRB 61 1090 1014 0000 0712 1981 2874", "NRB [IBAN]"],
    ["NRB 61-1090-1014-0000-0712-1981-2874", "NRB [IBAN]"],
    ["NRB 61109010140000071219812874", "NRB [IBAN]"],
    ["tel. +48600700800", "tel. [PHONE]"],
    ["tel. 0048 600 700 800", "tel. [PHONE]"],
    ["tel. 48600700800", "tel. [PHONE]"],
    ["Zwrot 125,00 zł za T-1001", "Zwrot 125,00 zł za T-1001"],
    ["Status T-123456789", "Status T-123456789"],
    ["Status T-48600700800", "Status T-48600700800"],
    ["Status ABC123456789", "Status ABC123456789"],
  ])("redacts %s", (text, expected) => expect(redactText(text)).toBe(expected));

  it("redacts an API key in text", () => {
    expect(redactText(`key: lsv2_pt_${"a1".repeat(16)}_abc`)).toBe("key: [SECRET_DETECTED]");
    expect(redactText(`use sk-${"Ab3".repeat(12)} now`)).toBe("use [SECRET_DETECTED] now");
  });

  it("cuts text longer than MAX_REDACT_CHARS before the regexes run", () => {
    const started = performance.now();
    const result = redactText("a".repeat(50_000));
    expect(performance.now() - started).toBeLessThan(200);
    expect(result).toBe(`${"a".repeat(MAX_REDACT_CHARS)}[TRUNCATED]`);
  });

  it("redacts PII inside the kept part of long text", () =>
    expect(redactText(`a@b.pl ${"x".repeat(MAX_REDACT_CHARS)}`).startsWith("[EMAIL] ")).toBe(true));

  it("does not cut text of exactly MAX_REDACT_CHARS", () =>
    expect(redactText("a".repeat(MAX_REDACT_CHARS))).toBe("a".repeat(MAX_REDACT_CHARS)));

  it("leaves text without PII or secrets unchanged", () =>
    expect(redactText("Zamówienie T-1 jest w drodze.")).toBe("Zamówienie T-1 jest w drodze."));
});

describe("PII_PATTERNS", () => {
  const matches = (pattern: string, text: string) =>
    [...text.matchAll(new RegExp(pattern, "g"))].map((match) => match[0]);

  it.each([
    [
      "ibanPl",
      "IBAN PL61 1090 1014 0000 0712 1981 2874 i PL611090101400000712198128 koniec",
      "[IBAN]",
    ],
    ["nrbPl", "NRB 61 1090 1014 0000 0712 1981 2874 i 61-1090-1014-0000-0712-1981-2874", "[IBAN]"],
    [
      "phonePl",
      "Dzwoń +48 600 700 800, +48600700800, 0048 600 700 800, 600-700-800 albo 600700800, T-1001 i 125,00 zł",
      "[PHONE]",
    ],
  ] as const)("%s finds what redactText masks", (key, text, placeholder) => {
    const found = matches(PII_PATTERNS[key], text);
    expect(found.length).toBeGreaterThan(0);
    expect(redactText(text).split(placeholder).length - 1).toBe(found.length);
    expect(found.reduce((rest, match) => rest.replace(match, placeholder), text)).toBe(
      redactText(text),
    );
  });

  it("are regex sources without flags", () => {
    expect(typeof PII_PATTERNS.ibanPl).toBe("string");
    expect(typeof PII_PATTERNS.phonePl).toBe("string");
    expect(typeof PII_PATTERNS.nrbPl).toBe("string");
  });
});

describe("hmacId", () => {
  it("hmacId is stable and secret-dependent", () => {
    expect(hmacId("u1", "a".repeat(32))).toBe(hmacId("u1", "a".repeat(32)));
    expect(hmacId("u1", "a".repeat(32))).not.toBe(hmacId("u1", "b".repeat(32)));
    expect(hmacId("u1", "a".repeat(32))).toMatch(/^h_[0-9a-f]{32}$/);
  });
});

describe("describeErrorForLog", () => {
  it("describeErrorForLog keeps name and code, redacts and truncates the message", () => {
    const error = Object.assign(new TypeError(`write to a@b.pl ${"x".repeat(600)}`), {
      code: "E_TOOL",
      status: 502,
    });
    const described = describeErrorForLog(error);
    expect(described.name).toBe("TypeError");
    expect(described.code).toBe("E_TOOL");
    expect(described.status).toBe(502);
    expect(described.message.startsWith("write to [EMAIL] ")).toBe(true);
    expect(described.message).toHaveLength(500);
    expect(described.stack).toBeDefined();
    expect(described.stack).not.toContain("a@b.pl");
  });

  it("describes a thrown non-Error value without code or stack", () => {
    const described = describeErrorForLog("failed for a@b.pl");
    expect(described).toEqual({ name: "NonError", message: "failed for [EMAIL]" });
  });
});

describe("describeInvalidArgumentsForLog", () => {
  const zodLike = (message: string) =>
    Object.assign(new Error(message), {
      name: "ZodError",
      issues: [
        { path: ["ticketId"], message: "Jan Kowalski is invalid" },
        { path: ["items", 0, "sku"], message: "x" },
      ],
    });

  it("gives the name and the Zod issue paths, without messages", () =>
    expect(describeInvalidArgumentsForLog(zodLike("Jan Kowalski"))).toEqual({
      name: "ZodError",
      issuePaths: ["ticketId", "items.0.sku"],
    }));

  it("finds the issues on toolError and cause", () => {
    const wrapper = Object.assign(new Error("Error invoking tool with kwargs Jan"), {
      toolError: new Error("parse", { cause: zodLike("Jan") }),
    });
    expect(describeInvalidArgumentsForLog(wrapper)).toEqual({
      name: "Error",
      issuePaths: ["ticketId", "items.0.sku"],
    });
  });

  it("gives only the name when no issues are attached", () =>
    expect(describeInvalidArgumentsForLog(new TypeError("kwargs Jan"))).toEqual({
      name: "TypeError",
    }));
});
