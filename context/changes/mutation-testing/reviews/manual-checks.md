# Sprawdzenia ręczne: mutation-testing

Wykonane 2026-12-10 na gałęzi `mutation-testing`, po przeglądzie implementacji (commit `e34856f`, `break: 55`). Maszyna: AMD Ryzen 7 4700U, 8 rdzeni, Node v24.21.0.

## 1.5 `reviews/mutation-baseline.md`

Plik ma tabelę per plik: 29 plików z listy po rozwinięciu katalogów, z liczbą mutantów, Killed, Survived, Timeout, NoCoverage, wynikiem i czasem. Ma też łączny czas (66 min 57 s, drugi przebieg 66 min 34 s), maszynę i liczbę workerów (7) oraz uzasadnienie `break`: pierwotnie 60, po F5 z przeglądu 55. Wynik: zgodny z planem.

Trzeci pełny przebieg, na `01ef7d8`: wynik 82,66, `stryker` kod 0, `--check` kod 0.

## 1.6 Osłabiony test daje Survived i kod 1 z `--check`

Usunięcie samych asercji z `tests/unit/domain/usage-day.test.ts` nie wystarczyło. Mutanty arytmetyczne w `secondsUntilNextUtcDay` zabija też `tests/unit/api/tenant-budget.test.ts:127` (nagłówek `Retry-After: 50400`). Dane z `killedBy` w `reports/mutation/mutation.json`:

```text
ArithmeticOperator 14 Killed  tests/unit/api/tenant-budget.test.ts
BlockStatement     12 Killed  tests/unit/api/tenant-budget.test.ts
MethodExpression    5 Killed  tenant-budget, usage-ledger, run-usage, usage-day
```

Osłabione na czas próby: cztery asercje `expect(secondsUntilNextUtcDay(...)).toBe(...)` w `usage-day.test.ts` (samo wywołanie, bez `expect`) i asercja `retry-after` w `tenant-budget.test.ts:127`.

```text
$ npm run test:mutation -- --mutate src/domain/usage-day.ts
ERROR Final mutation score 33.33 under breaking threshold 55, setting exit code to 1 (failure).
stryker=1

$ node scripts/mutation-modules.mjs --check reports/mutation/mutation.json --files src/domain/usage-day.ts
| `src/domain/usage-day.ts` | 9 | 2 | 4 | 0 | 0 | 33.33 | 100.00 | 95.00 | **below threshold** |
1 file(s) failed the check against mutation-baseline.json (margin 5 points): src/domain/usage-day.ts (below threshold)
check=1

$ git checkout -- tests/unit/domain/usage-day.test.ts tests/unit/api/tenant-budget.test.ts
```

Wynik: zgodny z planem. 4 mutanty Survived, `--check` kończy się kodem 1 dla tego pliku. Oba testy przywrócone (`git diff` pusty). Przed przywróceniem: wynik 100, kod 0.

## 3.2 i 3.3 przeniesione na po merge'u

Decyzja właściciela z 2026-12-10, po F2 z przeglądu. Próbne PR z gałęzi od `mutation-testing` mają w diffie do `main` cały config (`mutation-baseline.json`, `stryker.config.mjs`, `mutation.yml`), więc każdy mutowałby całą listę. PR z samym `.md` nie dostałby statusu `skipped`. 3.2 i 3.3 robimy po merge'u PR #65, z gałęzi od `main`, razem z 3.4.

## 2.4 Pełna lista w CI i `timeout-minutes`

Po F2 PR #65 zmienia config (`mutation-baseline.json`, `stryker.config.mjs`, `mutation.yml`), więc job `mutation` mutuje całą listę zamiast mieć status `skipped`. To jest pełny przebieg, którego wymaga 2.4.

Przebieg 1, run `48545009317` (commit `4bb0f8d`, limit 60 min):

```text
changes   success  12:23:30 → 12:23:35
mutation  cancelled 12:23:38 → 13:23:54
13:23:47 Mutation testing 46% (elapsed: ~58m, remaining: ~1h 8m) 781/1361 tested (88 survived, 9 timed out)
13:23:51 ##[error]The operation was canceled.
```

Ekstrapolacja: ~2 h 10 min (≈130 min) na pełną listę na `ubuntu-latest`. 130 × 1,5 = 195, więc najpierw `timeout-minutes: 195` (decyzja właściciela, `docs/TO-BE-DISCUSSED.md`, T32).

Przebieg 2, run `48556259792` (commit `44a13a4`, limit 195 min):

```text
changes   success  13:26:22 → 13:26:26
mutation  success  13:26:29 → 14:58:52   (92 min)
Final mutation score of 82.59 is greater than or equal to break threshold 55
Done in 91 minutes and 49 seconds.
--check: 29 wierszy, wszystkie "ok" (najniższy: model-prices.ts 63.16, próg 58.15; triage.ts n/a, próg -5.00)
```

Log `changes` wybrał całą listę, zgodnie z diffem (PR zmienia pliki-wyzwalacze), a krok porównania wyników bazowych przeszedł (na `main` nie ma jeszcze `mutation-baseline.json`). Podsumowanie joba zawiera tabelę `## Mutation score`. 92 × 1,5 = 138, więc `timeout-minutes: 140`.

Wynik: zgodny z planem, z jedną różnicą. PR tej zmiany nie ma `mutation` w stanie `skipped`, bo po F2 zmiana configu wymusza pełną listę. Szkicowy PR dotykający całej listy nie był potrzebny: pełny przebieg zrobił sam PR #65. `sast` na PR #65: pass.
