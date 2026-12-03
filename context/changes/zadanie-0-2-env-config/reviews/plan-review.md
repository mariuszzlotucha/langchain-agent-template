<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Konfiguracja środowiska z walidacją Zod (zadanie 0.2)

- **Plan**: `context/changes/zadanie-0-2-env-config/plan.md`
- **Mode**: Deep
- **Date**: 2026-12-03
- **Verdict**: REVISE → SOUND po poprawkach
- **Findings**: 0 critical, 2 warnings, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | PASS |
| Lean Execution | PASS |
| Architectural Fitness | WARNING |
| Blind Spots | WARNING |
| Plan Completeness | WARNING |

## Grounding

6/6 ścieżek ✓, 4/4 twierdzenia o Zod sprawdzone eksperymentem (1 obalone: `superRefine`), brief↔plan ✓.

Sprawdzone na Zod 4.6.7:
- `z.preprocess(..., z.string().optional())` daje w `z.output` pole `?: string | undefined`; `Partial<Env>` przyjmuje `{ FALLBACK_MODEL: undefined }` przy `exactOptionalPropertyTypes`.
- `""` i brak klucza dają wartość domyślną; puste pole opcjonalne znika z obiektu wynikowego.
- `z.url({ protocol: /^postgres(ql)?$/ })` przyjmuje `postgres://` i `postgresql://`, odrzuca `mysql://` i tekst bez URL.
- Domyślne komunikaty i pola problemów nie zawierają wartości wejściowej, chyba że `reportInput: true` albo własna funkcja `error` korzysta z `iss.input`.

## Findings

### F1 — Układ commitów niezgodny z /10x-implement

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — realny kompromis; warto się zatrzymać
- **Dimension**: Architectural Fitness
- **Location**: Implementation Approach; Phase 2 (2.5); Phase 3 (3.4)
- **Detail**: Plan zakładał jeden commit `feat(config)` dla faz 1–2, a `/10x-implement` commituje na końcu każdej fazy (`10x-implement/SKILL.md:229`). Faza 1 trafiłaby do osobnego commita wbrew zasadzie „jeden commit na zadanie”. Commity jako kryteria Manual dublowały rytuał commitu.
- **Fix A ⭐ Recommended**: Połącz fazy 1 i 2 w jedną.
  - Strength: Jeden commit zadania zgodnie z Global Constraints.
  - Tradeoff: Większa faza.
  - Confidence: HIGH — zachowanie opisane w skillu.
  - Blind spot: None significant.
- **Fix B**: 3 fazy i 3 commity.
  - Strength: Mniejsze kroki.
  - Tradeoff: Łamie zasadę jednego commita na zadanie.
  - Confidence: HIGH.
  - Blind spot: None significant.
- **Decision**: FIXED (Fix A) — plan ma 2 fazy; Progress przenumerowany.

### F2 — superRefine nie uruchamia się po błędzie pola

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — realny kompromis; warto się zatrzymać
- **Dimension**: Blind Spots
- **Location**: Critical Implementation Details
- **Detail**: Zod 4.6.7 pomija `superRefine`, gdy którekolwiek pole ma błąd (`zod/v4/core/schemas.js:34-48`). Konfigurację z kilkoma błędami poprawia się w dwóch startach.
- **Fix A ⭐ Recommended**: Wpisz fakt do planu i zaakceptuj.
  - Strength: Prosty kod; testy planu łamią po jednej regule.
  - Tradeoff: Czasem dwa starty.
  - Confidence: HIGH — sprawdzone eksperymentem.
  - Blind spot: None significant.
- **Fix B**: Reguły z `when: () => true`.
  - Strength: Wszystkie błędy naraz.
  - Tradeoff: Callback na niezwalidowanych danych.
  - Confidence: MED.
  - Blind spot: Zachowanie `when` w kolejnych wersjach Zod.
- **Decision**: FIXED (Fix A)

### F3 — Podsumowanie gubi brakujące klucze opcjonalne i query z URL

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — szybka decyzja; poprawka oczywista
- **Dimension**: Blind Spots
- **Location**: Phase 1, zmiana 4 (`startup-summary.ts`)
- **Detail**: Puste `FALLBACK_MODEL` znika z obiektu po parsowaniu, więc `Object.keys(env)` go pominie. Format `protocol//host/path` gubi `?sslmode=require`.
- **Fix**: Iteruj `Object.keys(envSchema.shape)`; query zostaje, chyba że ma parametr `password`.
- **Decision**: FIXED

### F4 — Mgliste polecenia weryfikacji

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — szybka decyzja; poprawka oczywista
- **Dimension**: Plan Completeness
- **Location**: Phase 2 (2.1, 2.2), Phase 3 (3.3, zmiana 2)
- **Detail**: Brak uruchamialnych poleceń dla kontroli `.env.example`; „na PR” mimo lokalnego merge; odnośnik do SHA commita, który jeszcze nie istnieje.
- **Fix**: Konkretne polecenia `npx tsx --input-type=module -e …`; „po `git push`”; wiersz „Zrobione (zadanie 0.2)” bez SHA.
- **Decision**: FIXED
