# Pomiar bazowy testów mutacyjnych (faza 1)

Pierwszy pełny przebieg `npm run test:mutation` na całej liście z `mutation-modules.txt`, 2026-12-10. Z tego przebiegu wychodzą `mutation-baseline.json` i globalny `break` w `stryker.config.mjs`.

## Wyniki per plik

Kolumny:

- „Mutanty” to wszystkie mutanty pliku, a „Ważne” to mutanty liczone do wyniku. Różnica to mutanty statyczne, pominięte przez `ignoreStatic: true` (status `Ignored`).
- Wynik to (Killed + Timeout) / (Killed + Timeout + Survived + NoCoverage) × 100, tak samo jak w `scripts/mutation-modules.mjs`.
- Czas to suma czasów przebiegów testów dla mutantów pliku (pole `duration` w `reports/mutation/mutation.json`). Liczy się go na wszystkich workerach razem, więc nie jest to czas zegarowy.

| Plik | Mutanty | Ważne | Killed | Survived | Timeout | NoCoverage | Wynik | Czas |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `src/adapters/in-memory-usage-ledger.ts` | 11 | 11 | 11 | 0 | 0 | 0 | 100,00 | 87 s |
| `src/adapters/prometheus-metrics.ts` | 140 | 140 | 127 | 13 | 0 | 0 | 90,71 | 841 s |
| `src/agents/support/approval-description.ts` | 31 | 31 | 26 | 1 | 0 | 4 | 83,87 | 274 s |
| `src/agents/support/approval-policy.ts` | 28 | 28 | 20 | 8 | 0 | 0 | 71,43 | 95 s |
| `src/agents/support/approval-ttl.ts` | 15 | 12 | 12 | 0 | 0 | 0 | 100,00 | 129 s |
| `src/agents/support/approvals.ts` | 32 | 30 | 29 | 1 | 0 | 0 | 96,67 | 234 s |
| `src/agents/support/refund-approval.ts` | 62 | 62 | 38 | 19 | 4 | 1 | 67,74 | 826 s |
| `src/agents/support/turn-stats.ts` | 20 | 20 | 20 | 0 | 0 | 0 | 100,00 | 258 s |
| `src/agents/support/turn-usage.ts` | 11 | 11 | 11 | 0 | 0 | 0 | 100,00 | 160 s |
| `src/api/common/budget/tenant-budget.guard.ts` | 27 | 27 | 24 | 1 | 0 | 2 | 88,89 | 207 s |
| `src/api/common/metrics/http-metrics.middleware.ts` | 30 | 28 | 25 | 1 | 2 | 0 | 96,43 | 673 s |
| `src/api/common/metrics/turn-metrics.ts` | 23 | 23 | 19 | 4 | 0 | 0 | 82,61 | 269 s |
| `src/api/conversations/approvals.service.ts` | 298 | 298 | 218 | 58 | 0 | 22 | 73,15 | 1372 s |
| `src/api/metrics/metrics.controller.ts` | 27 | 26 | 23 | 3 | 0 | 0 | 88,46 | 18 s |
| `src/config/refund-policy.ts` | 2 | 2 | 1 | 0 | 1 | 0 | 100,00 | 90 s |
| `src/domain/identity.ts` | 1 | 1 | 1 | 0 | 0 | 0 | 100,00 | 14 s |
| `src/domain/refund.ts` | 67 | 67 | 62 | 2 | 3 | 0 | 97,01 | 497 s |
| `src/domain/ticket.ts` | 5 | 5 | 5 | 0 | 0 | 0 | 100,00 | 87 s |
| `src/domain/triage.ts` | 3 | 0 | 0 | 0 | 0 | 0 | n/a | 0 s |
| `src/domain/usage-day.ts` | 9 | 6 | 6 | 0 | 0 | 0 | 100,00 | 38 s |
| `src/middleware/run-limit-reset.ts` | 6 | 6 | 5 | 1 | 0 | 0 | 83,33 | 142 s |
| `src/middleware/run-token-budget.ts` | 68 | 68 | 57 | 11 | 0 | 0 | 83,82 | 634 s |
| `src/observability/model-prices.ts` | 19 | 19 | 12 | 7 | 0 | 0 | 63,16 | 34 s |
| `src/observability/model-usage.ts` | 26 | 26 | 26 | 0 | 0 | 0 | 100,00 | 273 s |
| `src/observability/run-usage.ts` | 192 | 192 | 167 | 21 | 0 | 4 | 86,98 | 3051 s |
| `src/observability/token-estimate.ts` | 2 | 2 | 2 | 0 | 0 | 0 | 100,00 | 60 s |
| `src/tools/context-budget.ts` | 38 | 37 | 31 | 6 | 0 | 0 | 83,78 | 74 s |
| `src/tools/request-refund.tool.ts` | 86 | 86 | 58 | 23 | 1 | 4 | 68,60 | 594 s |
| `src/workflows/refund.workflow.ts` | 97 | 97 | 74 | 18 | 3 | 2 | 79,38 | 762 s |
| **Razem** | **1376** | **1361** | **1110** | **198** | **14** | **39** | **82,59** | **11 794 s** |

`src/domain/triage.ts` ma 3 mutanty i wszystkie są statyczne, więc plik nie ma wyniku (`n/a`). W `mutation-baseline.json` ma wartość `0`. `--check` nie odrzuca pliku bez ważnych mutantów. Gdy plik dostanie logikę wykonywaną w czasie działania, podnieś jego wartość bazową w tym samym PR.

## Przebieg

- Łączny czas: 66 min 57 s, w tym przebieg wstępny (dry run) 85 s, 1104 testy. Drugi pełny przebieg, już z `break: 60`, trwał 66 min 34 s.
- Maszyna: AMD Ryzen 7 4700U with Radeon Graphics, `nproc` = 8, Node v24.21.0, Linux.
- Workery: 7 procesów test runnera (domyślne `concurrency` Strykera, czyli `nproc − 1`). Czas CPU: 23 277 s user i 1155 s system, średnio 6,1 rdzenia.
- `timeoutMS` i `concurrency` zostają domyślne (5000 ms i współczynnik 1,5). 14 mutantów skończyło się Timeout. Żaden test HTTP nie dał Timeout zamiast Killed na niezmienionym kodzie: przebieg wstępny przeszedł oba razy.
- Mutacja jednego pliku (`npm run test:mutation -- --mutate src/domain/usage-day.ts`) trwa 1 min 20 s. Dry run z `vitest.related` uruchamia tylko powiązane testy (473), a potem 6 mutantów.

## Wybrany `break`

`break: 60`. Najniższy wynik pliku to 63,16 (`src/observability/model-prices.ts`). Zaokrąglony w dół do pełnych 5 punktów daje 60. Łączny wynik przebiegu to 82,59, więc pełny przebieg ma zapas ponad 22 punktów. `break` działa tylko jako bezpiecznik na cały przebieg. Właściwą bramką są progi per plik: wynik bazowy z `mutation-baseline.json` minus 5 punktów. Wartości bazowe są zaokrąglone w dół do 0,01, więc ten sam przebieg zawsze przechodzi `--check`. `break` i wartości bazowe zmieniamy tylko w górę.

**Zmiana po przeglądzie implementacji (F5 w `reviews/impl-review.md`): `break: 55`.** `break: 60` był ostrzejszy od progu per plik dla `src/observability/model-prices.ts`: wynik bazowy 63,15 minus 5 punktów daje próg 58,15. PR, który zmienia tylko ten plik i dostaje wynik od 58,15 do 60, przeszedłby `--check`, ale nie `break`. Nowa reguła: `break` to najniższy próg per plik (wynik bazowy minus 5, tylko pliki z ważnymi mutantami) zaokrąglony w dół do 5 punktów. 58,15 daje 55. Pilnuje tego test w `tests/unit/scripts/mutation-modules.test.ts`. To nie jest obniżenie progu bez powodu: wartość wynika z tej samej reguły, którą od teraz stosujemy przy każdej zmianie wartości bazowych.

Pliki z najniższym wynikiem, do poprawy testów w osobnej zmianie:

| Plik | Wynik | Survived | NoCoverage |
|---|---:|---:|---:|
| `src/observability/model-prices.ts` | 63,16 | 7 | 0 |
| `src/agents/support/refund-approval.ts` | 67,74 | 19 | 1 |
| `src/tools/request-refund.tool.ts` | 68,60 | 23 | 4 |
| `src/agents/support/approval-policy.ts` | 71,43 | 8 | 0 |
| `src/api/conversations/approvals.service.ts` | 73,15 | 58 | 22 |

## Obserwacje

- **Migające testy.** Dwa pełne przebiegi dały ten sam wynik każdego pliku i ten sam łączny wynik 82,59. Jedyna różnica: w `src/api/common/metrics/http-metrics.middleware.ts` 5 mutantów zmieniło status z Killed na Timeout (25/2 w pierwszym przebiegu, 20/7 w drugim). Timeout liczy się jako wykryty, więc wynik się nie zmienił. Przebieg wstępny przeszedł bez błędów w obu przebiegach.
- **Wyciek `collectDefaultMetrics`** (research §2). Przez 67 minut w 7 długo żyjących workerach nie pojawiło się ostrzeżenie `MaxListenersExceededWarning`, błąd pamięci ani restart workera z błędem. Wyciek nie wpływa na wynik ani na czas na tej maszynie.
- **`--mutate` z pustą listą.** `npx stryker run --mutate ""` kończy się kodem 1 po 2 s i nie tworzy `reports/mutation/mutation.json`. Stryker ostrzega `No files found for mutation`, a runner vitest z `related: true` nie znajduje testów: `ERROR Stryker No tests were executed`. To inaczej, niż przewidywał research §3 (kod 0 i wynik NaN). Workflow i tak kończy krok błędem przy pustym `FILES` (fail closed).
- **TypeScript 7 a `tsconfigFile`.** Stryker przepisuje `tsconfig.json` w sandboksie funkcją `ts.parseConfigFileTextToJson`, której TypeScript 7 nie eksportuje. Pierwsza próba kończyła się błędem `TypeError: ts.parseConfigFileTextToJson is not a function`. `tsconfig.json` nie ma `extends` ani `references`, więc przepisywanie nie jest potrzebne. `stryker.config.mjs` wskazuje w `tsconfigFile` nieistniejący plik i sandbox dostaje `tsconfig.json` bez zmian.
