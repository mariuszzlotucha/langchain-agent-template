import { describe, expect, it } from "vitest";
import { describeErrorForLog, hmacId, redactText } from "../../../src/observability/redact.js";

describe("redactText", () => {
  it("redacts PII", () =>
    expect(
      redactText("Pisz na jan.kowalski@example.com lub +48 600 700 800, karta 4111 1111 1111 1111"),
    ).toBe("Pisz na [EMAIL] lub [PHONE], karta [CARD]"));

  it("redacts PL IBAN before card numbers", () =>
    expect(redactText("PL61 1090 1014 0000 0712 1981 2874")).toBe("[IBAN]"));

  it("redacts an API key in text", () => {
    expect(redactText(`key: lsv2_pt_${"a1".repeat(16)}_abc`)).toBe("key: [SECRET_DETECTED]");
    expect(redactText(`use sk-${"Ab3".repeat(12)} now`)).toBe("use [SECRET_DETECTED] now");
  });

  it("leaves text without PII or secrets unchanged", () =>
    expect(redactText("Zamówienie T-1 jest w drodze.")).toBe("Zamówienie T-1 jest w drodze."));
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
