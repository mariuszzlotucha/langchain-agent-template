<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Metryki modelu w `/metrics` i zdarzenie `usage` w strumieniu rozmowy

- **Plan**: context/changes/metrics-and-usage/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4, 5
- **Date**: 2026-12-07
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 2 warnings, 6 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | WARNING |

Kryteria automatyczne wszystkich faz przechodzą: 1.1 (112 testów), 2.1 (148), 3.1 (450), 4.1 (45), 5.1 (485), `typecheck`, `lint`, `npm test` (1173) i `npm run test:integration` (85). Wiersze Manual 1.3, 3.3, 4.3, 5.3 i 5.4 nie są odhaczone. Zmienione asercje istniejących testów to konieczne skutki planu: nowe zdarzenie `usage` w listach kolejności i nowe pola w `toEqual`. Żadna nie jest osłabiona.

## Findings

### F1 — Zapis metryki HTTP bez try/catch w nasłuchu `close`

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/api/common/metrics/http-metrics.middleware.ts:28-38
- **Detail**: `metrics.record(...)` jest wywoływane w `res.on("close", ...)` bez try/catch. Wyjątek w nasłuchu EventEmittera staje się nieobsłużonym wyjątkiem procesu. prom-client rzuca w `Histogram.observe` dla wartości niebędącej liczbą i w `Counter.inc` dla wartości ujemnej. Każde inne miejsce zapisu metryki łapie wyjątek: `recordTurnMetrics`, `RunUsageCollector#recordMetric` i `record` w `retriever.ts`. Port nie gwarantuje, że nie rzuca.
- **Fix**: Owinąć `metrics.record` w try/catch (połknąć albo zalogować) i dodać test z portem, który rzuca.
- **Decision**: FIXED — Fix now: try/catch w nasłuchu `close`, test „does not crash the process when the metrics sink throws”

### F2 — Zatwierdzenie: `INVALID_DECISION` i `APPROVAL_EXPIRED` po starcie resume liczone jako `agent_turn{outcome="error"}`

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Plan Adherence
- **Location**: src/api/conversations/approvals.service.ts:234-284
- **Detail**: `resumeStarted = true` jest ustawiane przed `invoke`. Dwa przypadki trafiają więc do `outcome: "error"`. `INVALID_DECISION` (:251) oznacza, że HITL odrzucił edytowane argumenty w trakcie resume, czyli błąd wejścia klienta. `APPROVAL_EXPIRED` (:256) jest rzucany po resume z odrzuceniem, które się udało. Plan nie opisuje tych przypadków. Oba zawyżają odsetek błędów agenta, na którym zwykle opiera się alerty (S-24).
- **Fix A ⭐ Recommended**: Nie zapisywać tury przy `INVALID_DECISION`, a wygasłe zatwierdzenie z udanym resume zapisać z wynikiem resume (`final` albo `approval_required`). Dopisać ustalenie w `ustalenia.md`.
  - Strength: `outcome="error"` znaczy wtedy tylko awarię agenta, tak jak w rozmowie, gdzie odmowa przed otwarciem strumienia nie jest turą.
  - Tradeoff: Dwie dodatkowe gałęzie w `finally` i dwa testy.
  - Confidence: MED — zachowanie HITL przy `INVALID_DECISION` w trakcie resume trzeba potwierdzić testem.
  - Blind spot: Nie sprawdzono, czy po `INVALID_DECISION` w resume model zdążył już coś wywołać (koszt jest wtedy w `model_call` niezależnie od decyzji).
- **Fix B**: Zostawić `error` i zapisać to jako świadomą decyzję w `ustalenia.md`.
  - Strength: Zero zmian w kodzie; zachowanie zgodne z dokumentacją w kodzie.
  - Tradeoff: Alerty na `outcome="error"` będą łapać błędy klienta i wygaśnięcia.
  - Confidence: HIGH — tylko dokumentacja.
  - Blind spot: Przyszłe alerty z S-24 mogą tego nie uwzględnić.
- **Decision**: FIXED — Fix A: `INVALID_DECISION` z resume bez tury, `APPROVAL_EXPIRED` z wynikiem resume; ustalenie 102 i dwa testy

### F3 — `collectDefaultMetrics` w każdej instancji rdzenia bez sprzątania

- **Severity**: 💡 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/adapters/prometheus-metrics.ts:47, src/composition.ts (`overrides.metrics ?? new PrometheusMetrics()`)
- **Detail**: Każdy `PrometheusMetrics` uruchamia `monitorEventLoopDelay().enable()` i `PerformanceObserver` dla GC (`node_modules/prom-client/lib/metrics/eventLoopLag.js:46-49`, `gc.js:45-55`). Nic ich nie zatrzymuje, a `core.close()` ich nie zwalnia. W produkcji jest jeden rdzeń, więc skutek jest mały. Testy tworzą jednak wiele rdzeni bez nadpisania metryk, np. `tests/unit/composition.test.ts` około 15 razy.
- **Fix**: Dodać do adaptera `close()`, który czyści rejestr i wyłącza monitory, i wywoływać go z `OwnedResources` przy `core.close()`.
  - Strength: Zamyka cykl życia zasobu tak jak pool i checkpointer.
  - Tradeoff: prom-client nie ma publicznego API do zatrzymania `collectDefaultMetrics`; trzeba `register.clear()` i ewentualnie własne wyłączenie monitorów.
  - Confidence: MED — wymaga sprawdzenia typów prom-client 15.
  - Blind spot: Nie zmierzono realnego narzutu w testach.
- **Decision**: FIXED — Fix now: `PrometheusMetrics.close()` (`registry.clear()`) wołane z `core.close()` tylko dla własnego adaptera; prom-client 15.1.3 nie ma API do zatrzymania monitorów domyślnych metryk (komentarz w kodzie)

### F4 — Skrócony fragment przekracza budżet o znacznik i może rozciąć parę surogatów

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/tools/context-budget.ts:28-31
- **Detail**: `slice(0, left * 4) + " […]"` daje `left` tokenów plus 1 token znacznika, czyli `maxTokens + 1`. `slice` liczy jednostki UTF-16, więc może zostawić samotny surogat (emoji) w tekście dla dostawcy. Ryzyka pustego wyniku nie ma, bo minimum zmiennej to 200.
- **Fix**: Ciąć do `(left - estimateTokens(CUT_MARK)) * 4` i cofnąć o znak, gdy cięcie kończy się na wysokim surogacie; test na oba przypadki.
- **Decision**: FIXED — Fix now: cięcie z odjęciem znacznika i bez rozcinania surogatów; oczekiwana długość w istniejącym teście 800 → 796 znaków

### F5 — Czas tury i do pierwszego zdarzenia liczony od uzyskania dzierżawy, nie od startu żądania

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/api/conversations/conversations.service.ts:71-74
- **Detail**: Plan mówi „od startu żądania”, a `started = performance.now()` stoi po `threadLease.acquire`. Pod Postgresem pomija to jedną podróż do bazy. Opis `agent_time_to_first_event_seconds` w adapterze mówi o starcie żądania.
- **Fix**: Przenieść `started` przed `acquire` albo zmienić opis metryki na „od uzyskania dzierżawy wątku”.
- **Decision**: FIXED — Fix now: osobny znacznik `requestStarted` przed `acquire` dla metryki, log bez zmian

### F6 — Port metryk zależy od `observability/`

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/ports/metrics.ts:1
- **Detail**: Port importuje `ModelUsage` z `../observability/model-prices.js`. Inne porty importują tylko z `domain/` albo z innych portów (`ticket-repository.ts`, `retriever.ts`). Plan dopuścił ten import („albo przeniesiony do portu, jeśli reguły architektury tego wymagają”), a reguły przechodzą.
- **Fix**: Zostawić albo przenieść `ModelUsage` do `src/ports/metrics.ts` i importować go w `model-prices.ts`.
- **Decision**: FIXED — Fix now: `ModelUsage` w `src/ports/metrics.ts`, `model-prices.ts` re-eksportuje typ

### F7 — Retriever połyka błąd portu metryk bez logu

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/retrieval/retriever.ts:61-74
- **Detail**: Awaria portu w retrieverze ginie bez śladu („The retriever has no logger”). Collector i `recordTurnMetrics` logują `... metric failed` na `warn`.
- **Fix**: Zaakceptować albo wstrzyknąć logger do `RetrieverDeps`.
- **Decision**: FIXED — Fix now: opcjonalny `logger` w `RetrieverDeps`, warn „retrieval metric failed”

### F8 — Wiersze Manual jeszcze niewykonane, brak `reviews/manual-checks.md`

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: context/changes/metrics-and-usage/plan.md (Progress 1.3, 3.3, 4.3, 5.3, 5.4)
- **Detail**: Lekcja „Sprawdzenia ręczne z planu robi Claude w ramach implementacji” każe je wykonać przed `/10x-impl-review` i PR, z wynikami w `reviews/manual-checks.md`. Przegląd uruchomiono przed nimi.
- **Fix**: Wykonać 1.3–5.4 według Manual Testing Steps, zapisać wyniki w `reviews/manual-checks.md` i odhaczyć wiersze przed PR.
- **Decision**: FIXED — Fix now: 1.3, 3.3, 5.3, 5.4 wykonane (`reviews/manual-checks.md`); 4.3 czeka na `LANGSMITH_API_KEY`
