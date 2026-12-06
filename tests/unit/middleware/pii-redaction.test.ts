import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage,
} from "@langchain/core/messages";
import { describe, expect, it } from "vitest";
import { piiRedactionMiddleware, redactPii } from "../../../src/middleware/pii-redaction.js";

type BeforeModel = (state: { messages: BaseMessage[] }) => Promise<unknown> | unknown;

/** `beforeModel` of the middleware, called with a hand-built state. */
async function redactState(messages: BaseMessage[]): Promise<BaseMessage[] | undefined> {
  const hook = piiRedactionMiddleware().beforeModel;
  const run = (typeof hook === "function" ? hook : hook?.hook) as BeforeModel | undefined;
  if (run === undefined) throw new Error("beforeModel missing");
  const update = (await run({ messages })) as { messages: BaseMessage[] } | undefined;
  return update?.messages;
}

describe("redactPii", () => {
  it.each([
    ["napisz do jan@example.com", "napisz do [REDACTED_EMAIL]"],
    ["karta 4111 1111 1111 1111", "karta ****-****-****-1111"],
    ["IBAN PL61 1090 1014 0000 0712 1981 2874", "IBAN [REDACTED_IBAN_PL]"],
    ["iban pl61 1090 1014 0000 0712 1981 2874", "iban [REDACTED_IBAN_PL]"],
    ["IBAN PL61-1090-1014-0000-0712-1981-2874", "IBAN [REDACTED_IBAN_PL]"],
    ["NRB 61 1090 1014 0000 0712 1981 2874", "NRB [REDACTED_IBAN_PL]"],
    ["NRB 61109010140000071219812874", "NRB [REDACTED_IBAN_PL]"],
    ["NRB 61-1090-1014-0000-0712-1981-2874", "NRB [REDACTED_IBAN_PL]"],
    ["tel. +48 600 700 800", "tel. [REDACTED_PHONE_PL]"],
    ["tel. +48600700800", "tel. [REDACTED_PHONE_PL]"],
    ["tel. 0048 600 700 800", "tel. [REDACTED_PHONE_PL]"],
    ["tel. 48600700800", "tel. [REDACTED_PHONE_PL]"],
    ["tel. 600-700-800", "tel. [REDACTED_PHONE_PL]"],
    ["Zwrot 125,00 zł za T-1001", "Zwrot 125,00 zł za T-1001"],
    ["Status T-123456789", "Status T-123456789"],
    ["Status T-48600700800", "Status T-48600700800"],
    ["Status ABC123456789", "Status ABC123456789"],
  ])("%s", (text, expected) => expect(redactPii(text)).toBe(expected));
});

describe("piiRedactionMiddleware", () => {
  it("is named PiiRedaction", () => expect(piiRedactionMiddleware().name).toBe("PiiRedaction"));

  it("replaces only the content of a tool result and keeps every other field", async () => {
    const tool = new ToolMessage({
      content: "Kontakt: jan@example.com",
      tool_call_id: "c1",
      name: "search_knowledge_base",
      id: "t1",
      status: "error",
      artifact: { sources: [{ id: "S1" }] },
      metadata: { m: 1 },
      additional_kwargs: { a: 1 },
      response_metadata: { r: 1 },
    });

    const [, , redacted] =
      (await redactState([
        new HumanMessage({ content: "hej", id: "h1" }),
        new AIMessage({ content: "", id: "a1" }),
        tool,
      ])) ?? [];

    expect(ToolMessage.isInstance(redacted)).toBe(true);
    const out = redacted as ToolMessage;
    expect({
      content: out.content,
      tool_call_id: out.tool_call_id,
      name: out.name,
      id: out.id,
      status: out.status,
      artifact: out.artifact,
      metadata: out.metadata,
      additional_kwargs: out.additional_kwargs,
      response_metadata: out.response_metadata,
    }).toEqual({
      content: "Kontakt: [REDACTED_EMAIL]",
      tool_call_id: "c1",
      name: "search_knowledge_base",
      id: "t1",
      status: "error",
      artifact: { sources: [{ id: "S1" }] },
      metadata: { m: 1 },
      additional_kwargs: { a: 1 },
      response_metadata: { r: 1 },
    });
  });

  it("redacts the text blocks of array content and keeps other blocks", async () => {
    const image = { type: "image_url", image_url: { url: "data:," } };
    const [out] =
      (await redactState([
        new HumanMessage({
          content: [{ type: "text", text: "tel. +48600700800" }, image],
          id: "h1",
          name: "anna",
          additional_kwargs: { k: "v" },
        }),
      ])) ?? [];

    expect([out?.content, out?.name, out?.id, out?.additional_kwargs]).toEqual([
      [{ type: "text", text: "tel. [REDACTED_PHONE_PL]" }, image],
      "anna",
      "h1",
      { k: "v" },
    ]);
  });

  it("redacts only the last employee message and the tool results after the last AI message", async () => {
    const messages = [
      new SystemMessage("a@b.pl"),
      new HumanMessage({ content: "stary a@b.pl", id: "h1" }),
      new AIMessage({ content: "", id: "a1" }),
      new ToolMessage({ content: "stary c@d.pl", tool_call_id: "c0", id: "t0" }),
      new HumanMessage({ content: "nowy a@b.pl", id: "h2" }),
      new AIMessage({ content: "e@f.pl", id: "a2" }),
      new ToolMessage({ content: "nowy c@d.pl", tool_call_id: "c1", id: "t1" }),
    ];

    const out = (await redactState(messages))?.map((m) => m.text);

    expect(out).toEqual([
      "a@b.pl",
      "stary a@b.pl",
      "",
      "stary c@d.pl",
      "nowy [REDACTED_EMAIL]",
      "e@f.pl",
      "nowy [REDACTED_EMAIL]",
    ]);
  });

  it("returns no update when nothing matches", async () =>
    expect(await redactState([new HumanMessage({ content: "T-1001", id: "h1" })])).toBeUndefined());
});
