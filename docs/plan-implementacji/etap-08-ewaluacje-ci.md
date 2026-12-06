# Etap 8. Ewaluacje i CI

## Zadanie 8.1: Ewaluatory i progi

**Files:**
- Create: `evals/evaluators/citations.ts`, `evals/evaluators/tool-trajectory.ts`, `evals/evaluators/approval.ts`, `evals/evaluators/groundedness.ts`
- Create: `evals/thresholds.ts`, `evals/check-thresholds.ts`, `tests/unit/evals/*.test.ts`

**Interfaces:**
- Produces:

```ts
interface EvalRunOutput { answer: string | null; citations: string[]; retrievedSourceIds: string[]; retrievedTexts: string[]; toolsCalled: string[]; awaitingApproval: boolean }
interface EvalReference { expectedTools: string[]; expectApproval: boolean; mustCiteSources: string[] }
type Evaluator = (args: { outputs: EvalRunOutput; referenceOutputs: EvalReference }) => Promise<{ key: string; score: number; comment?: string }> | { key: string; score: number; comment?: string };
const citationsValid: Evaluator;   // key "citations_valid": every citation ∈ retrievedSourceIds → 1, else 0
const mustCite: Evaluator;         // key "must_cite": share of mustCiteSources present in citations; empty list → 1
const toolTrajectory: Evaluator;   // key "tool_trajectory": expectedTools is an ordered subsequence of toolsCalled → 1, else 0
const approvalExpected: Evaluator; // key "approval_expected": awaitingApproval === expectApproval → 1, else 0
function createGroundednessEvaluator(judge: BaseChatModel): Evaluator;
// key "groundedness"; withStructuredOutput(z.object({ grounded: z.boolean(), reason: z.string() }).meta({ title: "groundedness" }))
// .withRetry({ stopAfterAttempt: 2 }); no answer or awaitingApproval → score 1, comment "skipped"
const THRESHOLDS = { citations_valid: 1.0, must_cite: 0.9, tool_trajectory: 0.9, approval_expected: 1.0, groundedness: 0.8 } as const;
function checkThresholds(scores: Readonly<Record<string, readonly number[]>>, thresholds: Readonly<Record<string, number>>): { passed: boolean; failures: Array<{ key: string; mean: number; threshold: number }> };
// missing key → failure with mean 0
```

**Poprawka (eval-runs):** `EvalRunOutput` ma dwa rodzaje cytowań zamiast `retrievedSourceIds`: `rawCitations` (identyfikatory `S…` ze `structuredResponse`, przed walidacją) i `retrievedIds` (identyfikatory `S…` wyników wyszukiwania w wątku). `citationsValid` porównuje `rawCitations` z `retrievedIds`. Powód: `finalizeSupportAnswer` usuwa nieznane cytowania (ustalenie 95), więc `citations_valid` liczone na gotowej odpowiedzi zawsze dawałoby 1 i nie wykryłoby regresji. `citations` to `sourceId` (nazwy plików) po walidacji, dla `must_cite`. Schemat sędziego ma pola w kolejności `reason`, `grounded` (zadanie 11.27). Pliki: `evals/types.ts`, `evals/evaluators/*.ts`, `evals/thresholds.ts` (bez osobnego `check-thresholds.ts`).

- [ ] **Step 1: Napisz testy jednostkowe** każdego ewaluatora (groundedness z `fakeModel().structuredResponse({ grounded: true, reason: "ok" })`) oraz `checkThresholds`.
  - Średnia 0.85 dla `groundedness` przy progu 0.8 → przechodzi.
  - Brak klucza → `failures` zawiera ten klucz z `mean: 0`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Zaimplementuj.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** — `feat(evals): add evaluators and CI thresholds`

## Zadanie 8.2: Dataset, synchronizacja, runner

**Files:**
- Create: `evals/datasets/support-qa.jsonl`, `evals/fixtures/kb/zwroty.md`, `evals/fixtures/kb/dostawa.md`, `evals/fixtures/kb/reklamacje.md`
- Create: `evals/target.ts`, `evals/run-evals.ts`, `scripts/sync-dataset.ts`
- Modify: `package.json` — skrypt `"evals": "tsx --env-file=.env evals/run-evals.ts"`

**Interfaces:**
- Consumes: `createCore` (pełny rdzeń), ewaluatory i progi (8.1), `ingestDocuments`, `loadMarkdownDir` (3.2), `hmacId` (1.2).
- Produces:
  - `createEvalTarget(core: Core): (inputs: { message: string }) => Promise<EvalRunOutput>` — tenant `eval`, `userIdHash = hmacId("eval-user", secret)`, nowa rozmowa na przykład
  - linia JSONL: `{ "id": "<uuid>", "inputs": { "message": string }, "outputs": EvalReference }`
  - `DATASET_NAME = "support-qa"`

Dataset zawiera co najmniej 10 przykładów:
- 6 pytań do bazy wiedzy z `mustCiteSources`;
- 2 zwroty do 100 zł (`expectedTools: ["get_ticket", "request_refund"]`, `expectApproval: false`);
- 2 zwroty powyżej 100 zł (`expectApproval: true`).

`sync-dataset.ts` traktuje repozytorium jako źródło prawdy:
1. `hasDataset` / `createDataset`.
2. `createExamples` dla nowych `id`, `updateExamples` dla istniejących.
3. `deleteExamples` dla przykładów, których nie ma w pliku.

`run-evals.ts`:
1. `createCore(loadEnv(process.env))`.
2. Ingestion `evals/fixtures/kb` dla tenanta `eval`.
3. `evaluate(target, { data: DATASET_NAME, evaluators: [...], experimentPrefix: "support-qa", maxConcurrency: 2, client })`.
4. Zebranie `evaluationResults.results` po kluczach i `checkThresholds`.
5. Wypisanie tabeli wyników i `process.exitCode = 1`, jeśli bramka nie przeszła.

`evals/target.ts` buduje `EvalRunOutput` z wyniku `supportAgent.invoke`:
- `toolsCalled` z `AIMessage.tool_calls` w kolejności, bez `support_answer`;
- źródła z `collectTurnSources`;
- `answer` i `citations` z `finalizeSupportAnswer`.

**Poprawka (eval-runs):** target woła `core.conversationAgent`, nie `supportAgent`: tylko on ma checkpointer i `request_refund` z zatwierdzeniem (HITL). Sygnatura to `createEvalTarget(core, client)`. Każde wywołanie dostaje własny `new LangChainTracer({ client })` (ustalenie 96). `awaitingApproval` pochodzi z `getPendingApprovals`, źródła wątku z `collectThreadSources`. Runner buduje rdzeń w pamięci: `loadEnv({ ...process.env, PERSISTENCE: "memory" })`, bez bazy. Skrypty: `"evals": "tsx --env-file-if-exists=.env evals/run-evals.ts"` i `"evals:sync": "tsx --env-file-if-exists=.env scripts/sync-dataset.ts"` (ustalenie 94). Synchronizacja: `createExamples` z `reference_outputs`, `updateExamples` z `outputs` (ustalenie 97). Runner kończy się kodem 1 także wtedy, gdy bieg któregoś przykładu skończył się błędem. Dataset ma 13 przykładów (z zadaniem 10.8), automatyczne zwroty to 20 zł i 30 zł na T-1001. Opis: `evals/README.md`.

- [ ] **Step 1: Napisz test jednostkowy** `createEvalTarget` na `createTestCore` (scenariusz zwrotu 25000) → `{ awaitingApproval: true, toolsCalled: ["request_refund"] }`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Zaimplementuj target, runner, synchronizację i dataset.
- [ ] **Step 4:** Run `npm test` → PASS. Ręcznie (z kluczami i bazą): `npm run evals:sync && npm run evals` → tabela wyników i kod wyjścia 0.
- [ ] **Step 5: Commit** — `feat(evals): add support-qa dataset, sync script and gated runner`

## Zadanie 8.3: CI z bramką ewaluacji

**Files:** Modify: `.github/workflows/ci.yml`

Joby:
- **`check`:** `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`.
- **`integration`:** z zadania 4.1.
- **`evals`:**
  - uruchamiany tylko dla `pull_request`, `needs: [check, integration]`;
  - `services.postgres: image pgvector/pgvector:pg17` z healthcheckiem;
  - `env`: `DATABASE_URL`, `OPENAI_API_KEY` i `LANGSMITH_API_KEY` z sekretów, `LANGSMITH_TRACING: "true"`, `API_KEY` i `REDACTION_HMAC_SECRET` z sekretów;
  - kroki: `npm ci`, `npm run db:setup`, `npm run evals:sync`, `npm run evals`;
  - każdy krok z warunkiem `if: env.OPENAI_API_KEY != '' && env.LANGSMITH_API_KEY != ''`, bo sekretów nie można użyć w `if` na poziomie joba.

**Poprawka (eval-runs):** job `evals` różni się od opisu wyżej:
- `needs: [changes, check]`, bez `integration`. Rdzeń działa w pamięci (`PERSISTENCE: "memory"`), więc bez usługi Postgresa i bez `npm run db:setup`. Ścieżkę Postgresa pokrywa job `integration`.
- Działa tylko, gdy diff dotyka agenta. Job `changes` ma drugie wyjście `agent` (wzorzec `^(src|evals|scripts)/|^package(-lock)?\.json$|^\.github/workflows/ci\.yml$`). `false` tylko wtedy, gdy lista zmian jest niepusta i żaden plik nie pasuje.
- Brak sekretów albo zmiennych to błąd, nie pominięcie. Krok sprawdza `LANGSMITH_API_KEY`, `MODEL`, `JUDGE_MODEL`, `EMBEDDING_MODEL` i `EMBEDDING_DIMENSIONS` i kończy job z `::error::`. Klucz dostawcy sprawdza `loadEnv`. Warunek `if` na każdym kroku pomijałby job po cichu, a wymagany check przechodziłby bez evali. Wyjątek (decyzja z PR #39): zmienna repozytorium `EVALS_ENABLED` włącza job. Dopóki nie jest `true`, job jest zielony z ostrzeżeniem i nic nie uruchamia, bo sekretów jeszcze nie ma. Przełącznik trzeba włączyć przed dodaniem `evals` do wymaganych checków rulesetu `main`.
- Klucze dostawców i `LANGSMITH_API_KEY` z `secrets`, modele z `vars`. `API_KEY` i `REDACTION_HMAC_SECRET` job losuje (`openssl rand -hex 32`, maskowane).
- Sekrety Dependabota muszą mieć te same klucze: PR-y Dependabota z `package-lock.json` uruchamiają `evals`. Opis: `evals/README.md`.

- [ ] **Step 1:** Zmień workflow.
- [ ] **Step 2:** Sprawdź składnię YAML: `npx --yes js-yaml .github/workflows/ci.yml > /dev/null` → brak błędu. Schemat GitHub Actions sprawdza dopiero pierwszy przebieg na gałęzi: `gh run watch` → joby `check` i `integration` zielone.
- [ ] **Step 3: Commit** — `ci: add integration tests and gated evals`
