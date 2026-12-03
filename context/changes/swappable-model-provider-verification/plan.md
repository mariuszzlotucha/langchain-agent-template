# Dokończenie sprawdzenia ręcznego wymiennego dostawcy modelu: Implementation Plan

## Overview

Zarchiwizowana zmiana `swappable-model-provider` (F-02) nie ma zapisanych wyników sprawdzenia ręcznego. Ten plan zapisuje wyniki prób przeprowadzonych 2026-12-03 i domyka wyciek ogona klucza w `scripts/model-check.ts`, który wyszedł przy próbie 2.3.

## Current State Analysis

- Plan `context/archive/2026-12-03-swappable-model-provider/plan.md` ma pustą sekcję „Wyniki sprawdzenia ręcznego”. Wiersze Manual 1.4–1.6 i 2.2–2.4 są nieodhaczone. Folder jest w archiwum, więc umownie tylko do odczytu.
- Próby 1.4–1.6 i 2.3 przeprowadzono 2026-12-03 na fałszywych kluczach. Wyniki są w sekcji „Wyniki sprawdzenia ręcznego” poniżej.
- `scripts/model-check.ts:11-19`: `redactKeys` podmienia tylko pełną wartość klucza z `process.env`.
- OpenAI w błędzie 401 odsyła klucz zamaskowany po swojemu, np. `sk-fake-**********E123` (prefiks i ostatnie 4 znaki). Ten tekst nie zawiera pełnej wartości, więc `redactKeys` go przepuszcza.
- `scripts/model-check.ts:22-25`: `describeError` wypisuje `name: message` przez `redactKeys`. `print` (`:27-30`) też przechodzi przez `redactKeys`.
- Testów nie ma (M-1, 2026-12-03). Bramka to `npm run typecheck && npm run lint`.

## Desired End State

- `npm run model:check` z błędnym kluczem kończy się kodem 1.
- Komunikat zawiera powód (np. `401 Incorrect API key provided`), ale nie zawiera ani pełnej wartości klucza, ani jego zamaskowanej postaci. W miejscu maski stoi `[masked key]`.
- Wyniki prób z 2026-12-03 są zapisane w tym planie.

### Key Discoveries:

- Format maski OpenAI to ciąg bez spacji z gwiazdkami w środku: `sk-fake-**********E123`. Inni dostawcy maskują inaczej, ale wzorzec „token bez białych znaków zawierający `***`” łapie typowe formy.
- `scripts/model-check.ts` nie importuje pakietów dostawców (granica z F-02). Zmiana jej nie narusza.

## What We're NOT Doing

- Próba 2.2 (`model:check` z prawdziwym kluczem, kod 0, długość wektora równa `EMBEDDING_DIMENSIONS`). Odłożona decyzją z 2026-12-03, zostaje otwarta.
- Edycja zarchiwizowanego planu `swappable-model-provider`. Wyniki trafiają tutaj.
- Redakcja w `src/api/main.ts`. Jego komunikat startowy pochodzi z konstruktorów SDK i nie zawiera odpowiedzi dostawcy z kluczem.
- Testy automatyczne (M-1).
- Zmiany w prywatnym `.env` użytkownika. Brak prefiksu w `EMBEDDING_MODEL` to rzecz do poprawy po stronie użytkownika.

## Implementation Approach

Jedna faza. `redactKeys` w `scripts/model-check.ts` dostaje drugi krok po podmianie pełnych wartości: każdy token bez białych znaków, który zawiera co najmniej trzy kolejne `*`, zamienia się na `[masked key]`. Działa to bez znajomości klucza, więc łapie też maski kluczy spoza `process.env`.

## Phase 1: Redakcja zamaskowanego klucza w model:check

### Overview

Wyjście `model:check` nie zdradza klucza ani w pełnej, ani w zamaskowanej postaci.

### Changes Required:

#### 1. Redakcja w skrypcie

**File**: `scripts/model-check.ts`

**Intent**: Po podmianie pełnych wartości kluczy `redactKeys` usuwa też zamaskowane klucze odesłane przez dostawcę, bo ich ogon (ostatnie znaki) jest częścią sekretu.

**Contract**:
- `redactKeys(text: string): string` zachowuje obecny pierwszy krok (pełne wartości → `[<VAR_NAME>]`).
- Drugi krok zamienia każdy token pasujący do `/\S*\*{3,}\S*/g` na `[masked key]`.
- Nie obcina końcowej kropki ani przecinka, jeśli należą do tokenu. Prostota jest ważniejsza od interpunkcji.
- Komentarz przy funkcji podaje przykład formatu OpenAI (`sk-…****…E123`).
- `describeError` i `print` nadal korzystają z `redactKeys` bez zmian.

### Success Criteria:

#### Automated Verification:

- Type checking i lint: `npm run typecheck && npm run lint`

#### Manual Verification:

- `npm run model:check` z błędnym kluczem OpenAI (np. `OPENAI_API_KEY=sk-fake-SECRETVALUE123`) kończy się kodem 1, a wyjście zawiera `[masked key]` i nie zawiera ani `SECRETVALUE123`, ani `E123`
- Wyniki zapisane w sekcji „Wyniki sprawdzenia ręcznego”

---

## Testing Strategy

### Unit Tests:

- Brak (M-1).

### Manual Testing Steps:

1. `npm run build` niepotrzebny: skrypt idzie przez `tsx`.
2. Uruchom `SUMMARY_MODEL= EMBEDDING_MODEL=openai:text-embedding-3-small OPENAI_API_KEY=sk-fake-SECRETVALUE123 npm run model:check; echo $?`. Zmienne środowiska mają pierwszeństwo przed `--env-file`.
3. Sprawdź: kod 1, `[masked key]` w komunikacie, `grep -c "E123\|SECRETVALUE"` na wyjściu daje 0.
4. Dopisz wynik do sekcji poniżej.

### Wyniki sprawdzenia ręcznego

**2026-12-03, przed zmianą. Próby dla `swappable-model-provider`, wiersze 1.4–1.6 i 2.3.**

Warunki:
- `npm run build`, potem `node --env-file=.env dist/api/main.js` z nadpisaniem zmiennych w środowisku.
- Klucze fałszywe, bo start nie łączy się z siecią.
- Lokalny `.env` ma `EMBEDDING_MODEL` bez prefiksu, więc każda próba nadpisywała `EMBEDDING_MODEL=openai:text-embedding-3-small` i `SUMMARY_MODEL=` (puste).

| Wiersz | Próba | Wynik |
|---|---|---|
| 1.4 | `MODEL=openai:gpt-4.1-mini`, puste `SUMMARY_MODEL`, `OPENAI_API_KEY` ustawiony | Start OK, `GET /v1/health` → 200. Podsumowanie startu: `SUMMARY_MODEL=openai:gpt-4.1-mini`, klucze jako `set`/`missing`. ✅ |
| 1.5 | brak `OPENAI_API_KEY` | `OPENAI_API_KEY: is required for provider openai`, kod 1. ✅ |
| 1.5 | `MODEL=anthropic:claude-sonnet-5-5` bez `ANTHROPIC_API_KEY` | `ANTHROPIC_API_KEY: is required for provider anthropic`, kod 1. ✅ |
| 1.5 | anthropic + openai z kluczami, pusty `OPENROUTER_API_KEY` | Start OK, `/v1/health` → 200. Brak klucza nieużytego dostawcy nie przeszkadza. ✅ |
| 1.6 | `MODEL=foo:bar` | `MODEL: has unknown provider; use one of openai, anthropic, openrouter`, kod 1. ✅ |
| 1.6 | `EMBEDDING_MODEL=anthropic:x` | `EMBEDDING_MODEL: provider has no embeddings; use one of openai, openrouter`, kod 1. ✅ |
| 2.3 | `model:check`, `OPENAI_API_KEY=sk-fake-SECRETVALUE123` | Kod 1. Komunikat `Error: 401 Incorrect API key provided: sk-fake-**********E123. …`. Pełnej wartości brak, ale ogon `E123` widoczny. ⚠️ Powód tej zmiany. |
| 2.2 | `model:check` z prawdziwym kluczem | Nie wykonano (brak klucza; odłożone). |

Uwagi z przebiegu:
- W 1.4 podsumowanie pokazało `OPENROUTER_API_KEY: set`, choć `.env` go nie ma. Zmienna jest wyeksportowana w powłoce użytkownika, a `--env-file` nie nadpisuje zmiennych środowiska.
- Przy błędzie `ConfigError` Nest sam wypisuje go przez `ExceptionHandler` ze stosem, a dopiero potem `main.ts` wypisuje listę błędów. Komunikaty nie zawierają wartości kluczy.

**2026-12-03, po fazie 1 (c0213eb). Powtórzona próba 2.3.**

| Wiersz | Próba | Wynik |
|---|---|---|
| 2.3 | `SUMMARY_MODEL= EMBEDDING_MODEL=openai:text-embedding-3-small OPENAI_API_KEY=sk-fake-SECRETVALUE123 npm run model:check` | Kod 1. Komunikat `Error: 401 Incorrect API key provided: [masked key] You can find your API key at …`. `grep -c "E123\|SECRETVALUE"` na wyjściu = 0. ✅ |

## Performance Considerations

Brak.

## Migration Notes

Brak.

## References

- Zarchiwizowana zmiana: `context/archive/2026-12-03-swappable-model-provider/plan.md` (wiersze Manual 1.4–1.6, 2.2–2.4)
- Przegląd implementacji: `context/archive/2026-12-03-swappable-model-provider/reviews/impl-review.md` (F6, F1)
- Skrypt: `scripts/model-check.ts:11-30`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Redakcja zamaskowanego klucza w model:check

#### Automated

- [x] 1.1 Type checking i lint: `npm run typecheck && npm run lint` — c0213eb

#### Manual

- [x] 1.2 `model:check` z błędnym kluczem: kod 1, `[masked key]`, brak `SECRETVALUE123` i `E123` w wyjściu
- [x] 1.3 Wyniki zapisane w sekcji „Wyniki sprawdzenia ręcznego”
