import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { Command, END, type LangGraphRunnableConfig } from "@langchain/langgraph";
import type { Retriever } from "../../../ports/retriever.js";
import type { SourceRef } from "../../../tools/search-knowledge-base.tool.js";
import { buildDraftMessages } from "../prompts.js";
import { isStructuredOutputParseError, type TriageDraft, TriageDraftSchema } from "../schemas.js";
import type { TriageStateValue } from "../state.js";

/**
 * Sources of the cited ids that are among the fetched `documents`, in citation order without
 * repeats. Unknown ids are dropped.
 */
export function verifyDraftCitations(
  cited: readonly string[],
  documents: readonly { id: string; source: SourceRef }[],
): SourceRef[] {
  const byId = new Map(documents.map((document) => [document.id, document.source]));
  const sources: SourceRef[] = [];
  for (const id of new Set(cited)) {
    const source = byId.get(id);
    if (source !== undefined) sources.push(source);
  }
  return sources;
}

const unverified = () =>
  new Command({ goto: "escalate", update: { escalationReason: "unverified_citations" } });

/**
 * `draft_reply`: knowledge base fragments for the ticket subject, ids `S1…Sn`, and a draft from
 * the model's structured output. No fragments → `escalate` with `no_relevant_context`; no valid
 * citation, or a draft that does not fit the schema (too long, bad ids) → `escalate` with
 * `unverified_citations`; otherwise `auto_replied`. Registered with
 * `ends: ["escalate", END]`.
 */
export function createDraftReplyNode(deps: { model: BaseChatModel; retriever: Retriever }) {
  return async (state: TriageStateValue, config: LangGraphRunnableConfig) => {
    const ticket = state.ticket;
    if (ticket == null) throw new Error("draft_reply needs a loaded ticket");
    const result = await deps.retriever.retrieve(ticket.subject, { tenantId: state.tenantId });
    if (result.status === "no_relevant_context") {
      return new Command({
        goto: "escalate",
        update: { escalationReason: "no_relevant_context" },
      });
    }
    const documents = result.chunks.map((chunk, index) => {
      const id = `S${index + 1}`;
      const source: SourceRef = {
        id,
        sourceId: chunk.sourceId,
        chunkId: chunk.chunkId,
        title: chunk.title,
        ...(chunk.url === undefined ? {} : { url: chunk.url }),
      };
      return { id, title: chunk.title, text: chunk.text, source };
    });
    let draft: TriageDraft;
    try {
      const raw = await deps.model
        .withStructuredOutput(TriageDraftSchema)
        .invoke(buildDraftMessages(ticket, documents), config);
      draft = TriageDraftSchema.parse(raw);
    } catch (error) {
      if (!isStructuredOutputParseError(error)) throw error;
      return unverified();
    }
    const sources = verifyDraftCitations(draft.citedSourceIds, documents);
    if (sources.length === 0) return unverified();
    return new Command({
      goto: END,
      update: { draftReply: draft.draftReply, sources, outcome: "auto_replied", notes: "drafted" },
    });
  };
}
