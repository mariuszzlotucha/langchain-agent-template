# Etap 1. Modele, obserwowalność, kompozycja

## Zadanie 1.1: Fabryki modeli

**Files:**
- Create: `src/models/create-chat-model.ts`, `src/models/create-embeddings.ts`, `tests/unit/models/create-chat-model.test.ts`

**Interfaces:**
- Produces:
  - `interface ChatModelOptions { timeoutMs: number; maxRetries: number; apiKey?: string; temperature?: number }`
  - `createChatModel(spec: string, options: ChatModelOptions): Promise<BaseChatModel>`. `openai` i `anthropic` idą przez `initChatModel(spec, { maxRetries, temperature, apiKey, … })`: `openai` dostaje `timeout`, `anthropic` dostaje `clientOptions: { timeout }` (ustalenie 52). `openrouter` idzie przez `new ChatOpenRouter({ model, apiKey, maxRetries, temperature })`, bez timeoutu (ustalenie 53). Bez `baseUrl`. `ConfigurableModel` dziedziczy po `BaseChatModel` (sprawdzone).
  - `createEmbeddings(spec: string, options: { dimensions: number; apiKey?: string }): EmbeddingsInterface`. `spec` ma format `<dostawca>:<model>`, tak jak `EMBEDDING_MODEL`, np. `openai:text-embedding-3-small`. `openai` daje `new OpenAIEmbeddings({ model, dimensions, apiKey })`, a `openrouter` to samo z `configuration: { baseURL: OPENROUTER_BASE_URL }`. Dostawca bez embeddingów (`anthropic`) daje błąd. Listę dostawców i nazwy zmiennych z kluczami trzyma rejestr `src/models/providers.ts` (zmiana `swappable-model-provider`).

Ten test rozstrzyga otwarty punkt `archive/OCENA-I-DOBRE-PRAKTYKI.md` 11.2.3, czyli jednostkę `timeout`.

- [ ] **Step 1: Napisz test, który na razie nie przechodzi**

```ts
it("treats timeoutMs as milliseconds per attempt", async () => {
  const server = http.createServer(() => {}); // never answers
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as AddressInfo;
  const model = await createChatModel("openai:gpt-4.1-mini", { timeoutMs: 300, maxRetries: 0, baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: "sk-test" });
  const started = Date.now();
  await expect(model.invoke("ping")).rejects.toThrow();
  expect(Date.now() - started).toBeLessThan(2_000);
  server.closeAllConnections();
  server.close();
});
```

- [ ] **Step 2:** Run `npx vitest run tests/unit/models` → FAIL.
- [ ] **Step 3:** Zaimplementuj obie fabryki.
- [ ] **Step 4:** Run → PASS. Jeśli test trwa ≥ 2 s, to `timeout` jest w sekundach. Wtedy przelicz wartość w fabryce i opisz to w komentarzu.
- [ ] **Step 5: Commit** — `feat(models): add chat model and embeddings factories`

## Zadanie 1.2: Obserwowalność

Opis odpowiada stanowi po S-08 (`context/changes/langsmith-tracing/`). S-08 poprawił plan: `traceClientOptions` zamiast `hideInputs: env.LANGSMITH_HIDE_INPUTS`, `maxDepth: 24`, reguły sekretów w `redactText` i `describeErrorForLog`. Powody: ustalenia 57–64.

**Files:**
- Create: `src/observability/redact.ts`, `src/observability/langsmith.ts`, `src/observability/logger.ts`, `tests/unit/observability/*.test.ts`

**Interfaces:**
- Produces:
  - `hmacId(value: string, secret: string): string`, zwraca `"h_" + HMAC-SHA256(value).hex.slice(0, 32)`.
  - `redactText(text: string): string`. Zamiany wykonywane w tej kolejności:
    1. reguły sekretów `DEFAULT_SECRET_RULES` z `langsmith/anonymizer` → `[SECRET_DETECTED]` (klucze API, tokeny). Tekst błędu narzędzia trafia do trace'u, więc samo PII nie wystarczy (ustalenia 58 i 59);
    2. e-mail `/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g` → `[EMAIL]`;
    3. IBAN PL `/\bPL\d{2}(?:\s?\d{4}){6}\b/g` → `[IBAN]`;
    4. karta `/\b(?:\d[ -]?){13,19}\b/g` → `[CARD]`;
    5. telefon `/(?:\+48[\s-]?)?\b\d{3}[\s-]?\d{3}[\s-]?\d{3}\b/g` → `[PHONE]`.
  - `describeErrorForLog(error: unknown): { name: string; code?: string; status?: number; message: string; stack?: string }`. `message` to `redactText` z treści błędu, ucięte do 500 znaków. `stack` też po `redactText`, logowany tylko na `debug`. Zadanie 11.27 używa tej funkcji.
  - `anonymizeTraceValues = createAnonymizer((value) => redactText(value), { maxDepth: 24 })` (import z `langsmith/anonymizer`). Domyślne `maxDepth: 10` nie maskuje treści wiadomości w trace'u (ustalenie 62).
  - `traceClientOptions(env: Pick<Env, "LANGSMITH_API_KEY" | "LANGSMITH_HIDE_INPUTS" | "LANGSMITH_HIDE_OUTPUTS">): ClientConfig` zwraca `{ apiKey, anonymizer: anonymizeTraceValues }`, a do tego `hideInputs: true` tylko przy `LANGSMITH_HIDE_INPUTS` i `hideOutputs: true` tylko przy `LANGSMITH_HIDE_OUTPUTS`. Przy fladze `false` pola nie ma: jawne `false` wyłącza anonymizer dla tego pola (ustalenie 57). Anonymizer działa zawsze, także na metadanych i błędach (ustalenie 58).
  - `interface Tracing { client: Client | null; callbacks: BaseCallbackHandler[]; flush(): Promise<void> }`.
  - `createTracing(env: Pick<Env, "LANGSMITH_TRACING" | "LANGSMITH_API_KEY" | "LANGSMITH_PROJECT" | "LANGSMITH_HIDE_INPUTS" | "LANGSMITH_HIDE_OUTPUTS">): Tracing`:
    - gdy tracing jest wyłączony: `{ client: null, callbacks: [], flush: async () => {} }`;
    - gdy włączony: `new Client(traceClientOptions(env))` z `"langsmith"` (nie z `langsmith/client.js`, ustalenie 63), `callbacks: [new LangChainTracer({ client, projectName })]` i `flush` wywołujące `client.awaitPendingTraceBatches()`. `awaitAllCallbacks()` nie wystarczy, bo nie czeka na własny klient (ustalenie 64).
  - `createLogger(env: Pick<Env, "LOG_LEVEL">, destination?: DestinationStream): Logger` z ustawieniami:
    - `redact.paths`: `["req.headers.authorization", "req.headers.cookie", "*.apiKey", "*.password", "*.secret"]`;
    - `censor`: `"[REDACTED]"`;
    - `base`: `{ service: "langchain-agent-template" }`.

- [ ] **Step 1: Napisz testy, które na razie nie przechodzą**

```ts
it("redacts PII", () =>
  expect(redactText("Pisz na jan.kowalski@example.com lub +48 600 700 800, karta 4111 1111 1111 1111"))
    .toBe("Pisz na [EMAIL] lub [PHONE], karta [CARD]"));
it("redacts PL IBAN before card numbers", () => expect(redactText("PL61 1090 1014 0000 0712 1981 2874")).toBe("[IBAN]"));
it("hmacId is stable and secret-dependent", () => {
  expect(hmacId("u1", "a".repeat(32))).toBe(hmacId("u1", "a".repeat(32)));
  expect(hmacId("u1", "a".repeat(32))).not.toBe(hmacId("u1", "b".repeat(32)));
  expect(hmacId("u1", "a".repeat(32))).toMatch(/^h_[0-9a-f]{32}$/);
});
it("anonymizes nested trace values", () => expect(anonymizeTraceValues({ input: { text: "a@b.pl" } })).toEqual({ input: { text: "[EMAIL]" } }));
it("has no callbacks when tracing is off", () => expect(createTracing({ ...testEnv(), LANGSMITH_TRACING: false }).callbacks).toEqual([]));
it("does not set hideInputs or hideOutputs when the flags are false", () => {
  const options = traceClientOptions(testEnv({ LANGSMITH_HIDE_INPUTS: false, LANGSMITH_HIDE_OUTPUTS: false }));
  expect(options).not.toHaveProperty("hideInputs");
  expect(options).not.toHaveProperty("hideOutputs");
  expect(options.anonymizer).toBe(anonymizeTraceValues);
});
it("logger censors authorization header", () => {
  const lines: string[] = [];
  const logger = createLogger({ LOG_LEVEL: "info" }, { write: (l: string) => lines.push(l) });
  logger.info({ req: { headers: { authorization: "Bearer secret" } } }, "x");
  expect(lines[0]).toContain("[REDACTED]");
  expect(lines[0]).not.toContain("Bearer secret");
});
```

- [ ] **Step 2:** Run `npx vitest run tests/unit/observability` → FAIL.
- [ ] **Step 3:** Zaimplementuj trzy moduły.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(observability): add PII redaction, LangSmith client and logger`

## Zadanie 1.3: Kompozycja rdzenia i ADR 0002

**Files:**
- Create: `src/composition.ts`, `tests/support/test-core.ts`, `tests/unit/composition.test.ts`, `docs/adr/0002-kompozycja-rdzenia-poza-nest.md`

**Interfaces:**
- Consumes: `createChatModel` (1.1), `createTracing`, `createLogger` (1.2), `Env` (0.2).
- Produces (wersja etapu 1, kolejne zadania ją rozszerzają):
  - `interface Core { env; logger; models: CoreModels; tracing: Tracing; close(): Promise<void> }`
  - `interface CoreOverrides { logger?: Logger; models?: Partial<CoreModels> }`
  - `createCore(env: Env, overrides?: CoreOverrides): Promise<Core>`
  - (testy) `interface TestCoreOptions { env?: Partial<Env>; models?: Partial<CoreModels> }` — zadania 4.1–4.3 dopisują `checkpointer?`, `store?` i `ports?: Partial<CorePorts>`
  - (testy) `createTestCore(options?: TestCoreOptions): Promise<Core>` — wszystkie modele to `fakeModel()`, logger `pino({ level: "silent" })`

Modele:
- `agent` = `createChatModel(env.MODEL, { timeoutMs: env.MODEL_TIMEOUT_MS, maxRetries: 0 })`;
- `utility` = to samo, ale z `maxRetries: env.MODEL_MAX_RETRIES`;
- `summary` = `env.SUMMARY_MODEL` jak `utility`;
- `fallback` = `env.FALLBACK_MODEL` z `maxRetries: 0`, a gdy zmiennej nie ma: `null`.

`close()` jest idempotentne. Zamyka w kolejności: `tracing.flush()`, potem w etapie 4 `store.stop()` i `pool.end()`.

- [ ] **Step 1: Napisz testy, które na razie nie przechodzą**

```ts
it("builds core without network calls", async () => {
  const core = await createCore(testEnv({ FALLBACK_MODEL: undefined }));
  expect(core.models.fallback).toBeNull();
  await core.close();
});
it("close is idempotent", async () => {
  const core = await createTestCore();
  await core.close();
  await expect(core.close()).resolves.toBeUndefined();
});
```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Zaimplementuj `createCore` i `createTestCore`.
- [ ] **Step 4: Napisz ADR 0002**, wzorując się na ADR 0001.
  - Kontekst: Studio (`langgraphjs dev`), `tsx` i Vitest bez SWC nie dają DI Nest; ustalenia 11–12.
  - Decyzja: `createCore` w `src/composition.ts`, a Nest opakowuje go jednym providerem `CORE`.
  - Konsekwencje: przejście na opcję B z ADR 0001 sprowadza się do przeniesienia folderów.
- [ ] **Step 5:** Run `npm run typecheck && npm run lint && npm test` → PASS.
- [ ] **Step 6: Commit** — `feat(core): add framework-free composition root (ADR 0002)`
