import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
  type MessageContent,
  ToolMessage,
} from "@langchain/core/messages";
import {
  applyStrategy,
  createMiddleware,
  type ResolvedRedactionRule,
  resolveRedactionRule,
} from "langchain";
import { PII_PATTERNS } from "../observability/redact.js";

/**
 * The PII rules the model never sees, in this order: IBAN and NRB before the card, whose rule
 * would match their digits (same order as `redactText`). E-mail and card use the built-in
 * detectors of `langchain` (the card one checks Luhn); IBAN, NRB and phone use `PII_PATTERNS`,
 * which `resolveRedactionRule` compiles with `g`. NRB is redacted as `[REDACTED_IBAN_PL]`.
 */
const RULES: readonly ResolvedRedactionRule[] = [
  resolveRedactionRule({ piiType: "iban_pl", strategy: "redact", detector: PII_PATTERNS.ibanPl }),
  resolveRedactionRule({ piiType: "iban_pl", strategy: "redact", detector: PII_PATTERNS.nrbPl }),
  resolveRedactionRule({ piiType: "email", strategy: "redact" }),
  resolveRedactionRule({ piiType: "credit_card", strategy: "mask" }),
  resolveRedactionRule({ piiType: "phone_pl", strategy: "redact", detector: PII_PATTERNS.phonePl }),
];

/** Text with every PII rule applied: `[REDACTED_EMAIL]`, `****-****-****-1111` and so on. */
export function redactPii(text: string): string {
  let result = text;
  for (const rule of RULES) {
    result = applyStrategy(result, rule.detector(result), rule.strategy, rule.piiType);
  }
  return result;
}

/** Redacted content, or `null` when nothing matched. Array content: only `text` blocks. */
function redactContent(content: MessageContent): MessageContent | null {
  if (typeof content === "string") {
    const redacted = redactPii(content);
    return redacted === content ? null : redacted;
  }
  let changed = false;
  const blocks = content.map((block) => {
    if (block.type !== "text" || typeof block.text !== "string") return block;
    const text = redactPii(block.text);
    if (text === block.text) return block;
    changed = true;
    return { ...block, text };
  });
  return changed ? (blocks as MessageContent) : null;
}

/** The same message with new content: every other field stays, so the reducer swaps it by `id`. */
function withContent(message: BaseMessage, content: MessageContent): BaseMessage {
  const base = {
    content,
    additional_kwargs: message.additional_kwargs,
    response_metadata: message.response_metadata,
    ...(message.id === undefined ? {} : { id: message.id }),
    ...(message.name === undefined ? {} : { name: message.name }),
  };
  if (!ToolMessage.isInstance(message)) return new HumanMessage(base);
  return new ToolMessage({
    ...base,
    tool_call_id: message.tool_call_id,
    artifact: message.artifact,
    ...(message.status === undefined ? {} : { status: message.status }),
    ...(message.metadata === undefined ? {} : { metadata: message.metadata }),
  });
}

/**
 * Redacts PII in `beforeModel` in the last employee message and in the tool results after the
 * last AI message (the scope of `piiMiddleware` with `applyToInput` and `applyToToolResults`),
 * and rewrites them in the state: the history and the checkpoint keep `[REDACTED_EMAIL]`, not the
 * address. Unlike `piiMiddleware` it replaces only `content`: a tool result keeps `artifact`
 * (the `{ sources }` of citations), `status: "error"` and the other fields (ustalenie 86), and
 * text blocks of array content are redacted too. One middleware, one graph node per model call
 * (ustalenie 87). The model reply is not rewritten: it would drop `usage_metadata`.
 */
export function piiRedactionMiddleware() {
  return createMiddleware({
    name: "PiiRedaction",
    beforeModel: (state) => {
      const messages = state.messages;
      const lastHuman = messages.findLastIndex((m) => HumanMessage.isInstance(m));
      const lastAi = messages.findLastIndex((m) => AIMessage.isInstance(m));
      let changed = false;
      const next = messages.map((message, index) => {
        const inScope =
          index === lastHuman ||
          (lastAi !== -1 && index > lastAi && ToolMessage.isInstance(message));
        if (!inScope) return message;
        const content = redactContent(message.content);
        if (content === null) return message;
        changed = true;
        return withContent(message, content);
      });
      return changed ? { messages: next } : undefined;
    },
  });
}
