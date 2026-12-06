import type { Evaluator } from "../types.js";

/** 1 when every raw `S…` citation points at a search result of the thread. */
export const citationsValid: Evaluator = ({ outputs }) => {
  const retrieved = new Set(outputs.retrievedIds);
  const invalid = outputs.rawCitations.filter((id) => !retrieved.has(id));
  if (invalid.length === 0) return { key: "citations_valid", score: 1 };
  return {
    key: "citations_valid",
    score: 0,
    comment: `citations not in search results: ${invalid.join(", ")}`,
  };
};

/** Share of the required sources that the final answer cites. */
export const mustCite: Evaluator = ({ outputs, referenceOutputs }) => {
  const required = referenceOutputs.mustCiteSources;
  if (required.length === 0) return { key: "must_cite", score: 1 };
  const cited = new Set(outputs.citations);
  const missing = required.filter((source) => !cited.has(source));
  const score = (required.length - missing.length) / required.length;
  if (missing.length === 0) return { key: "must_cite", score };
  return { key: "must_cite", score, comment: `missing citations: ${missing.join(", ")}` };
};
