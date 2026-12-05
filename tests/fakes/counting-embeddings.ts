import { createHash } from "node:crypto";
import type { EmbeddingsInterface } from "@langchain/core/embeddings";

/**
 * Deterministic embeddings without network: the vector comes from sha256 of the text, stretched
 * to `dimensions` with further hashes of `${text}\u0000${block}`. The same text gives the same
 * vector. Every embedded text is recorded in `embeddedTexts`, in call order.
 */
export class CountingEmbeddings implements EmbeddingsInterface {
  readonly embeddedTexts: string[] = [];
  readonly #dimensions: number;

  constructor(options: { dimensions?: number } = {}) {
    this.#dimensions = options.dimensions ?? 8;
  }

  async embedDocuments(documents: string[]): Promise<number[][]> {
    this.embeddedTexts.push(...documents);
    return documents.map((text) => this.#vector(text));
  }

  async embedQuery(document: string): Promise<number[]> {
    this.embeddedTexts.push(document);
    return this.#vector(document);
  }

  #vector(text: string): number[] {
    const bytes: number[] = [];
    for (let block = 0; bytes.length < this.#dimensions; block++) {
      const input = block === 0 ? text : `${text}\u0000${block}`;
      bytes.push(...createHash("sha256").update(input).digest());
    }
    // Bytes 0..255 mapped to -1..1, so vectors point in different directions.
    return bytes.slice(0, this.#dimensions).map((byte) => byte / 127.5 - 1);
  }
}
