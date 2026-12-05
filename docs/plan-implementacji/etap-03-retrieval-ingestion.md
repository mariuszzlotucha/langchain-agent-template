# Etap 3. Retrieval i ingestion

## Zadanie 3.1: Pipeline retrieval

**Files:**
- Create: `src/ports/vector-index.ts`, `src/ports/retriever.ts`
- Create: `src/retrieval/fusion.ts`, `src/retrieval/quality-gate.ts`, `src/retrieval/query-transforms.ts`, `src/retrieval/retriever.ts`
- Create: `tests/fakes/static-vector-index.ts`, `tests/fakes/counting-embeddings.ts`, `tests/unit/retrieval/*.test.ts`

**Interfaces:**
- Produces:

```ts
interface ScoredChunk { chunkId: string; sourceId: string; title: string; url?: string; text: string; similarity: number }
interface IndexedChunk { tenantId: string; sourceId: string; chunkId: string; contentHash: string; title: string; url?: string; text: string; embedding: number[] }
interface VectorIndex {
  search(embedding: number[], options: { tenantId: string; k: number }): Promise<ScoredChunk[]>;
  existingHashes(tenantId: string, sourceId: string): Promise<Set<string>>;
  upsert(chunks: readonly IndexedChunk[]): Promise<number>; // inserted count
  deleteStale(tenantId: string, sourceId: string, keepHashes: readonly string[]): Promise<number>;
}
interface RetrievedChunk extends ScoredChunk { fusedScore: number }
type RetrievalResult = { status: "ok"; chunks: RetrievedChunk[] } | { status: "no_relevant_context"; chunks: [] };
interface Retriever { retrieve(query: string, scope: { tenantId: string }): Promise<RetrievalResult> }
function reciprocalRankFusion(rankings: readonly (readonly ScoredChunk[])[], k?: number /* 60 */): RetrievedChunk[];
function applyQualityGate(chunks: readonly RetrievedChunk[], options: { minScore: number; maxChunks: number }): RetrievalResult;
type QueryTransform = (query: string) => Promise<string[]>;
function createMultiQueryTransform(model: BaseChatModel, options: { variants: number }): QueryTransform;
function createRetriever(deps: { vectorIndex: VectorIndex; embeddings: EmbeddingsInterface; transform?: QueryTransform; minScore: number; topK: number; tracingClient: Client | null }): Retriever;
// tests/fakes
class StaticVectorIndex implements VectorIndex { constructor(results: readonly ScoredChunk[] | ((call: number) => ScoredChunk[])); readonly searches: Array<{ tenantId: string; k: number }> }
class CountingEmbeddings implements EmbeddingsInterface { readonly embeddedTexts: string[] } // 8-dim vectors from sha256(text)
```

Zasady:
- **RRF:** `fusedScore = Σ 1/(k + rank)`, ranking liczony od 1. Duplikaty `chunkId` są scalane, zostaje maksymalne `similarity`. Remis rozstrzyga `similarity` malejąco, a potem `chunkId` rosnąco.
- **Bramka jakości:** odrzuca fragmenty z `similarity < minScore`, a z pozostałych bierze pierwsze `maxChunks`.
- **Multi-query:**
  - schemat `z.object({ queries: z.array(z.string().min(2).max(300)).min(1).max(5) }).meta({ title: "multi_query" })`;
  - wynik to `[query, ...unikalne warianty]`, porównanie bez wielkości liter, po `trim`, bez samego zapytania;
  - wynik przycięty do `variants + 1` elementów;
  - każdy błąd modelu → `[query]`.
- **Retriever:**
  - osadza wszystkie zapytania jednym `embedDocuments`;
  - przeszukuje z `k = topK * 2` na każde zapytanie;
  - wynik przechodzi przez RRF, a potem bramkę jakości;
  - całość jest opakowana w `traceable(fn, { name: "retrieve", run_type: "retriever", client: tracingClient ?? undefined, processOutputs: (o) => ({ status: o.status, chunkIds: o.chunks.map((c) => c.chunkId) }) })`, więc trace nie zawiera treści fragmentów.

- [ ] **Step 1: Napisz testy, które na razie nie przechodzą**

```ts
it("fuses rankings with RRF k=60", () => {
  const r = reciprocalRankFusion([[a, b, c], [b, d]]);
  expect(r.map((x) => x.chunkId)).toEqual(["b", "a", "d", "c"]);
  expect(r[0]?.fusedScore).toBeCloseTo(1 / 61 + 1 / 62, 6);
});
it("gate keeps only chunks above minScore", () =>
  expect(applyQualityGate([f("x", 0.9), f("y", 0.2), f("z", 0.5)], { minScore: 0.3, maxChunks: 5 }).chunks.map((c) => c.chunkId)).toEqual(["x", "z"]));
it("gate reports no_relevant_context", () =>
  expect(applyQualityGate([f("y", 0.1)], { minScore: 0.3, maxChunks: 5 })).toEqual({ status: "no_relevant_context", chunks: [] }));
it("multi-query keeps original first and dedupes", async () => {
  const m = fakeModel().structuredResponse({ queries: ["zwrot pieniędzy", "jak zwrócić towar?"] });
  expect(await createMultiQueryTransform(m, { variants: 3 })("Jak zwrócić towar?")).toEqual(["Jak zwrócić towar?", "zwrot pieniędzy"]);
});
it("multi-query falls back on model error", async () => {
  const broken = { withStructuredOutput: () => ({ invoke: async () => { throw new Error("boom"); } }) } as unknown as BaseChatModel;
  expect(await createMultiQueryTransform(broken, { variants: 2 })("q")).toEqual(["q"]);
});
it("retriever embeds queries once and scopes by tenant", async () => {
  const index = new StaticVectorIndex([chunk("zwroty.md#1", 0.9)]);
  const embeddings = new CountingEmbeddings();
  const r = createRetriever({ vectorIndex: index, embeddings, transform: async (q) => [q, `${q} 2`], minScore: 0.3, topK: 3, tracingClient: null });
  const out = await r.retrieve("q", { tenantId: "t1" });
  expect(embeddings.embeddedTexts).toEqual(["q", "q 2"]);
  expect(index.searches).toEqual([{ tenantId: "t1", k: 6 }, { tenantId: "t1", k: 6 }]);
  expect(out.status).toBe("ok");
});
```

`f(id, similarity)` i `chunk(id, similarity)` to lokalne funkcje pomocnicze w teście. Fragment testowy ma `fusedScore` malejący w kolejności podania.

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Zaimplementuj.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(retrieval): add multi-query, RRF fusion and quality gate`

## Zadanie 3.2: Ingestion z deduplikacją i ADR 0003

**Files:**
- Modify: `package.json` — dodaj `"@langchain/textsplitters": "1.0.2"`
- Create: `src/ingestion/load-markdown.ts`, `src/ingestion/split.ts`, `src/ingestion/ingest.ts`
- Create: `tests/fakes/in-memory-vector-index.ts`, `tests/fixtures/kb/zwroty.md`, `tests/fixtures/kb/dostawa.md`, `tests/unit/ingestion/*.test.ts`
- Create: `docs/adr/0003-deduplikacja-bez-record-managera.md`

**Interfaces:**
- Consumes: `VectorIndex` (3.1).
- Produces:

```ts
interface SourceDocument { sourceId: string; title: string; url?: string; text: string }
function loadMarkdownDir(dir: string): Promise<SourceDocument[]>;
// only *.md, ≤ 1 MiB; sourceId = POSIX path relative to dir; title = first "# " heading or file name without extension
interface DocChunk { sourceId: string; chunkId: string; contentHash: string; title: string; url?: string; text: string }
function splitDocument(doc: SourceDocument, options?: { chunkSize?: number; chunkOverlap?: number }): Promise<DocChunk[]>;
// RecursiveCharacterTextSplitter, defaults 800 / 120; contentHash = sha256 hex; chunkId = `${sourceId}#${contentHash.slice(0, 12)}`; drop duplicate hashes
interface IngestReport { sources: number; chunksInserted: number; chunksSkipped: number; chunksDeleted: number; textsEmbedded: number }
function ingestDocuments(deps: { vectorIndex: VectorIndex; embeddings: EmbeddingsInterface }, input: { tenantId: string; documents: readonly SourceDocument[] }): Promise<IngestReport>;
class InMemoryVectorIndex implements VectorIndex {} // tests/fakes, cosine similarity, tenant filter
```

Algorytm dla każdego źródła:
1. Podział na fragmenty i policzenie hashy.
2. `existingHashes` z indeksu.
3. Osadzenie tylko nowych fragmentów.
4. `upsert`.
5. `deleteStale` z wszystkimi bieżącymi hashami źródła.

- [ ] **Step 1:** `npm install` (lockfile się zaktualizuje).
- [ ] **Step 2: Napisz testy.**
  - Pierwszy przebieg: `chunksInserted === textsEmbedded > 0`.
  - Drugi przebieg na tych samych plikach: `{ chunksInserted: 0, textsEmbedded: 0 }`, a `chunksSkipped` równe liczbie z pierwszego przebiegu.
  - Po zmianie treści `dostawa.md`: `chunksDeleted ≥ 1` i `chunksInserted ≥ 1`.
  - Wyszukiwanie dla tenanta `t2` po ingestion dla `t1` → `[]`.
  - `title` dla `zwroty.md` równe pierwszemu nagłówkowi.
- [ ] **Step 3:** Run → FAIL.
- [ ] **Step 4:** Zaimplementuj.
- [ ] **Step 5:** Run → PASS.
- [ ] **Step 6: Napisz ADR 0003.**
  - Kontekst: ustalenie 14 oraz ciężkie zależności `@langchain/community`.
  - Decyzja: hash treści + klucz `(tenant_id, source_id, content_hash)` + usuwanie nieaktualnych fragmentów źródła, czyli odpowiednik `cleanup: "incremental"`.
  - Konsekwencje: po aktualizacji `@langchain/core` do ≥ 1.5 można wrócić do `index()` z `@langchain/classic`.
- [ ] **Step 7: Commit** — `feat(ingestion): add markdown loading, splitting and hash-based dedupe (ADR 0003)`

**Stan po S-05 (2026-12-05, zmiana `knowledge-base-answers`):** ingestion usuwa też źródła, których nie ma już w katalogu:
- `VectorIndex` ma operację `deleteMissingSources(tenantId, keepSourceIds): Promise<number>`. Usuwa wszystkie fragmenty tenanta ze źródeł spoza listy i zwraca liczbę usuniętych źródeł.
- Po pętli po źródłach `ingestDocuments` woła `deleteMissingSources` z identyfikatorami wszystkich bieżących dokumentów. `documents` musi więc być całą bazą wiedzy tenanta, a nie jej częścią.
- `IngestReport` ma pole `sourcesDeleted`.
- Pusta lista dokumentów (pusty katalog) to błąd `AppError("VALIDATION_FAILED", "No documents to ingest")`. Bez tej reguły ingestion pustego katalogu usunęłaby całą bazę wiedzy tenanta.
- `InMemoryVectorIndex` jest adapterem produkcyjnym w `src/adapters/in-memory-vector-index.ts` (indeks przy `PERSISTENCE=memory`), a nie fałszywką w `tests/fakes/`.
