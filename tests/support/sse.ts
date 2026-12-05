/** One parsed SSE event. `data` is the parsed JSON of the `data:` line. */
export interface ParsedSseEvent {
  event: string;
  id: number;
  data: unknown;
}

/**
 * Parses an SSE response body into events, in order. Comment lines (`: ping`) are skipped, and so
 * is a block that has no `event:` line.
 */
export function parseSse(text: string): ParsedSseEvent[] {
  const events: ParsedSseEvent[] = [];
  for (const block of text.split("\n\n")) {
    let event: string | undefined;
    let id = Number.NaN;
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line === "" || line.startsWith(":")) continue;
      const colon = line.indexOf(":");
      const field = colon === -1 ? line : line.slice(0, colon);
      const value = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
      if (field === "event") event = value;
      else if (field === "id") id = Number(value);
      else if (field === "data") data.push(value);
    }
    if (event === undefined) continue;
    events.push({ event, id, data: data.length === 0 ? undefined : JSON.parse(data.join("\n")) });
  }
  return events;
}
