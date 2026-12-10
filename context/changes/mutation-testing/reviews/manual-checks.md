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
