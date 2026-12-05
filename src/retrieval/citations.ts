import { type BaseMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { z } from "zod";
import { NO_RELEVANT_CONTEXT, type SourceRef } from "../tools/search-knowledge-base.tool.js";
import { SOURCE_TOOL_NAMES } from "../tools/tool-names.js";

/** Warnings of the citation check; `AnswerWarning` in `finalize.ts` includes them. */
export type CitationWarning = "UNKNOWN_CITATION" | "MISSING_CITATIONS";

const SourceRefSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  chunkId: z.string(),
  title: z.string(),
  url: z.string().optional(),
});

const ArtifactSchema = z.object({ sources: z.array(SourceRefSchema) });

/** ToolMessages of source tools (`SOURCE_TOOL_NAMES`) after the last HumanMessage, in order. */
function turnSourceResults(messages: readonly BaseMessage[]): ToolMessage[] {
  const lastHuman = messages.findLastIndex((message) => HumanMessage.isInstance(message));
  return messages
    .slice(lastHuman + 1)
    .filter((message): message is ToolMessage => ToolMessage.isInstance(message))
    .filter((message) => message.name !== undefined && SOURCE_TOOL_NAMES.includes(message.name));
}

/**
 * Sources the answer of this turn may cite, by id, in the order the searches returned them.
 * A result without a valid artifact (e.g. a tool error) adds nothing.
 */
export function collectTurnSources(messages: readonly BaseMessage[]): Map<string, SourceRef> {
  const sources = new Map<string, SourceRef>();
  for (const message of turnSourceResults(messages)) {
    const artifact = ArtifactSchema.safeParse(message.artifact);
    if (!artifact.success) continue;
    for (const { url, ...source } of artifact.data.sources) {
      sources.set(source.id, url === undefined ? source : { ...source, url });
    }
  }
  return sources;
}

/**
 * `not_called` without a source tool result in this turn, `no_context` when every one of them
 * is `NO_RELEVANT_CONTEXT`, `found` otherwise.
 */
export function turnSearchOutcome(
  messages: readonly BaseMessage[],
): "not_called" | "no_context" | "found" {
  const results = turnSourceResults(messages);
  if (results.length === 0) return "not_called";
  return results.every((message) => message.text === NO_RELEVANT_CONTEXT) ? "no_context" : "found";
}

/**
 * Citations checked in code (tasks 5.4, 10.6): known ids become their sources in the answer's
 * order without repeats; unknown ids are dropped with `UNKNOWN_CITATION`. An answer citing
 * nothing while the turn has sources gets `MISSING_CITATIONS`. `needsHuman` is the caller's.
 */
export function validateCitations<Answer extends { citations: readonly string[] }>(
  answer: Answer,
  sources: ReadonlyMap<string, SourceRef>,
): { citations: SourceRef[]; warnings: CitationWarning[] } {
  const citations: SourceRef[] = [];
  let unknown = false;
  for (const id of new Set(answer.citations)) {
    const source = sources.get(id);
    if (source === undefined) unknown = true;
    else citations.push(source);
  }
  const warnings: CitationWarning[] = [];
  if (unknown) warnings.push("UNKNOWN_CITATION");
  if (answer.citations.length === 0 && sources.size > 0) warnings.push("MISSING_CITATIONS");
  return { citations, warnings };
}
