<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Odporność agenta na awarie modelu, ochrona PII i limit żądań

- **Plan**: context/changes/agent-guardrails/plan.md
- **Mode**: Deep
- **Date**: 2026-12-06
- **Verdict**: REVISE → SOUND po poprawkach
- **Findings**: 2 critical, 1 warning, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | PASS |
| Lean Execution | PASS |
| Architectural Fitness | PASS |
| Blind Spots | FAIL |
| Plan Completeness | FAIL |

## Grounding

12/12 ścieżek ✓, symbole ✓ (`TOOL_NAMES`, `tests/unit/config/env.test.ts`, migracje), brief↔plan ✓. Sprawdzone bez uwag: `runtime.writer` w `wrapModelCall` (`langchain/dist/agents/nodes/AgentNode.js:218`), tryb `custom` w strumieniu (`src/agents/support/stream.ts:74`), guard kontrolera po globalnym `APP_GUARD` (`@nestjs/core/helpers/context-creator.js:10-13`), brak `JSON.parse` treści `ToolMessage` w `src/`.

## Findings

### F1 — Walidacja czasu w loadEnv psuje istniejące testy env

- **Severity**: ❌ CRITICAL
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 1, zmiany 1 i 6
- **Detail**: Po zmianie zaczną rzucać dwa testy. `tests/unit/config/env.test.ts:279-289` ma `MODEL_TIMEOUT_MS=45000`, a 3×45000 > 120000. `:239-242` ma `FALLBACK_MODEL` przy domyślnych czasach, a 180000 > 120000. `.env.example:26` ma `MODEL_TIMEOUT_MS=60000` na sztywno. Warunek `/goal` zabrania zmian w testach, których plan nie wymienia.
- **Fix**: Wymienić oba testy w fazie 1 jako świadome zmiany i poprawić `.env.example:26`.
- **Decision**: FIXED

### F2 — Test „401 nie jest ponawiany” nie przejdzie na fakeModel

- **Severity**: ❌ CRITICAL
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Blind Spots
- **Location**: Current State Analysis, faza 1
- **Detail**: Domyślne `retryOn` czyta znacznik `getRetryable`, który ustawia tylko `AsyncCaller` (`@langchain/core/dist/utils/async_caller.js:139`). `fakeModel` rzuca bez callera (`fake_model_builder.js:150`). Próba: błąd `{ status: 401 }` dał `callCount` 3.
- **Fix**: Jawne `retryOn` (`isRetryableModelError`): znacznik, a bez niego status 400–407, 409 lub 413 oznacza brak ponowienia. Test na `fakeModel` i ustalenie w fazie 4.
  - Strength: Działa niezależnie od SDK dostawcy.
  - Tradeoff: Lista statusów skopiowana z core.
  - Confidence: HIGH — sprawdzone próbą.
  - Blind spot: Pole statusu błędu 401 w `ChatAnthropic` i `ChatOpenRouter`.
- **Decision**: FIXED

### F3 — Koszt tury po fallbacku liczony ceną głównego modelu

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Blind Spots
- **Location**: Faza 1
- **Detail**: `RunUsageCollector` wycenia każde wywołanie spec głównego modelu (`src/observability/run-usage.ts:37-40`). Nieudana próba ustawia `costUsd: null` dla całej tury (`:76-85`).
- **Fix A ⭐ Recommended**: Wycena per `runId` według `ls_model_name` z `handleChatModelStart`; `null` po błędzie zostaje.
  - Strength: Zgodne z komentarzem w kodzie; koszt fallbacku poprawny.
  - Tradeoff: Dodatkowa zmiana i test w fazie 1.
  - Confidence: MED — format `ls_model_name` per dostawca niesprawdzony.
  - Blind spot: Mapowanie `ls_model_name` na spec z cennika.
- **Fix B**: Tylko dokumentacja.
  - Strength: Zero kodu.
  - Tradeoff: Cichy błąd w raporcie kosztów.
  - Confidence: HIGH.
  - Blind spot: None significant.
- **Decision**: FIXED (Fix A, faza 1, zmiana 5a)

### F4 — Regex telefonu łapie duże kwoty i długie id ticketów

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Faza 2, testy
- **Detail**: Regex zamienia „100 000 000 zł” i „T-123456789” na `[PHONE]`. Wynik jest bezpieczny, bo `refundNeedsApproval` wymaga wtedy zatwierdzenia (`src/agents/support/refund-approval.ts:46-47`). `get_ticket` zwraca PII tylko w `subject` (`src/tools/get-ticket.tool.ts:17-24`).
- **Fix**: Test kwoty 9-cyfrowej, e-mail w `subject` w teście `get_ticket`, wpis w ryzykach szczątkowych THREAT-MODEL.
- **Decision**: FIXED

### F5 — Dwa niedookreślone kroki w fazie 4

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Faza 4
- **Detail**: Kryterium 4.1 nie miało polecenia, a T29 miało warunek „o ile”.
- **Fix**: Konkretne polecenie `grep`/`test -e` i usunięty warunek.
- **Decision**: FIXED
