import { AIMessage, type BaseMessage, HumanMessage } from "@langchain/core/messages";
import { describe, expect, it } from "vitest";
import {
  humanAuthorizedRefund,
  isEmployeeMessage,
  parseAmountsMinor,
  refundNeedsApproval,
} from "../../../src/agents/support/refund-approval.js";
import type { RefundPolicy } from "../../../src/domain/refund.js";

const POLICY: RefundPolicy = { autoApproveLimitMinor: 10000, maxAmountMinor: 100000 };
const REFUND = { ticketId: "T-1001", amountMinor: 5000 };

const employee = (text: string) => new HumanMessage(text);
const summary = (text: string) =>
  new HumanMessage({ content: text, additional_kwargs: { lc_source: "summarization" } });

describe("isEmployeeMessage", () => {
  it("accepts a human message and rejects a summary or an AI message", () => {
    expect(isEmployeeMessage(employee("Zwróć 50 zł"))).toBe(true);
    expect(isEmployeeMessage(summary("Zwróć 50 zł"))).toBe(false);
    expect(isEmployeeMessage(new AIMessage("Zwróć 50 zł"))).toBe(false);
  });
});

describe("parseAmountsMinor", () => {
  it.each([
    ["Zwróć 50 zł", [5000]],
    ["50,00 zł i 12.5 PLN", [5000, 1250]],
    ["1 000 zł", [100000]],
    ["1 000 zł", [100000]],
    ["50zł", [5000]],
    ["50.5 PLN", [5050]],
    ["ZWRÓĆ 50 ZŁ i 20 pln", [5000, 2000]],
    ["zwróć 50", []],
    ["T-1001", []],
    ["T-1001 500 zł", [50000]],
  ])("%j → %j", (text, expected) => {
    expect(parseAmountsMinor(text)).toEqual(expected);
  });
});

describe("humanAuthorizedRefund [RF16]", () => {
  const cases: Array<[string, BaseMessage[], boolean]> = [
    ["amount and ticket in the last message", [employee("Zwróć 50 zł za T-1001")], true],
    [
      "ticket earlier, amount in the last message",
      [employee("Co z T-1001?"), new AIMessage("Ticket jest otwarty."), employee("To zwróć 50 zł")],
      true,
    ],
    ["no amount", [employee("Obsłuż T-1001")], false],
    ["another amount", [employee("Zwróć 99 zł za T-1001")], false],
    ["another ticket", [employee("Zwróć 50 zł za T-2002")], false],
    [
      "amount not in the last message",
      [employee("Zwróć 50 zł za T-1001"), new AIMessage("Gotowe?"), employee("Dziękuję")],
      false,
    ],
    ["only a summary has the amount and ticket", [summary("Zwróć 50 zł za T-1001")], false],
    ["a longer ticket id is another ticket", [employee("Zwróć 50 zł za T-10011")], false],
    ["no messages", [], false],
  ];

  it.each(cases)("%s", (_name, messages, expected) => {
    expect(humanAuthorizedRefund(messages, REFUND)).toBe(expected);
  });
});

describe("refundNeedsApproval", () => {
  const input = (overrides: Partial<Parameters<typeof refundNeedsApproval>[0]> = {}) => ({
    messages: [employee("Zwróć 50 zł za T-1001")],
    ...REFUND,
    policy: POLICY,
    untrustedToolNames: new Set<string>(),
    ...overrides,
  });

  it("does not need approval for an ordered refund up to the limit", () => {
    expect(refundNeedsApproval(input())).toBe(false);
    expect(
      refundNeedsApproval(
        input({ messages: [employee("Zwróć 100 zł za T-1001")], amountMinor: 10000 }),
      ),
    ).toBe(false);
  });

  it("needs approval above the limit, even when ordered", () => {
    expect(
      refundNeedsApproval(
        input({ messages: [employee("Zwróć 250 zł za T-1001")], amountMinor: 25000 }),
      ),
    ).toBe(true);
  });

  it("needs approval without an employee order", () => {
    expect(refundNeedsApproval(input({ messages: [employee("Obsłuż T-1001")] }))).toBe(true);
  });

  it("needs approval while untrusted tools are configured", () => {
    expect(refundNeedsApproval(input({ untrustedToolNames: new Set(["orders__lookup"]) }))).toBe(
      true,
    );
  });
});
