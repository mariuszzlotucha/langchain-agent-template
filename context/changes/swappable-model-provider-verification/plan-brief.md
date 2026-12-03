# Dokończenie sprawdzenia ręcznego wymiennego dostawcy modelu: Plan Brief

> Full plan: `context/changes/swappable-model-provider-verification/plan.md`

## What & Why

Zmiana `swappable-model-provider` (F-02) trafiła do archiwum bez zapisanych wyników sprawdzenia ręcznego. Próby z 2026-12-03 przeszły, z jednym wyjątkiem. `npm run model:check` z błędnym kluczem pokazuje zamaskowany klucz odesłany przez OpenAI, `sk-fake-**********E123`, czyli z ostatnimi 4 znakami. Ten plan zapisuje wyniki i zamyka ten wyciek.

## Starting Point

`scripts/model-check.ts` redaguje tylko pełne wartości kluczy z `process.env`. Zamaskowana postać klucza w komunikacie dostawcy przechodzi bez zmian. Plan zarchiwizowanej zmiany jest tylko do odczytu, więc wyniki trafiają do tego planu.

## Desired End State

Błąd w `model:check` dalej mówi, co się stało (np. 401), ale w miejscu maski klucza stoi `[masked key]`. Wyniki prób 1.4–1.6 i 2.3 są zapisane w tym planie. 2.2 zostaje otwarte.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
|---|---|---|
| Redakcja maski | Token bez spacji z `***` → `[masked key]` | Łapie formaty maskowania różnych dostawców bez znajomości klucza i zostawia powód błędu. |
| Próba 2.2 | Odłożona | Brak prawdziwego klucza w `.env`. Decyzja z 2026-12-03. |
| Miejsce wyników | Sekcja „Wyniki sprawdzenia ręcznego” tego planu | Archiwum jest tylko do odczytu. |

## Scope

**In scope:**
- `redactKeys` w `scripts/model-check.ts`.
- Wyniki prób z 2026-12-03 w planie.
- Powtórzona próba 2.3 po zmianie.

**Out of scope:**
- Próba 2.2 z prawdziwym kluczem.
- Edycja archiwum.
- Redakcja w `src/api/main.ts`.
- Testy (M-1).
- Prywatny `.env`.

## Architecture / Approach

`redactKeys` robi dwa kroki. Pierwszy podmienia pełne wartości kluczy na `[<VAR_NAME>]`, tak jak dziś. Drugi zamienia każdy token pasujący do `/\S*\*{3,}\S*/g` na `[masked key]`. `describeError` i `print` korzystają z niej bez zmian.

## Phases at a Glance

| Phase | What it delivers | Key risk |
|---|---|---|
| 1. Redakcja zamaskowanego klucza w model:check | Wyjście bez ogona klucza, powtórzona próba 2.3 | Heurystyka nie złapie maski bez gwiazdek. |

**Prerequisites:** Brak. Wystarczy fałszywy klucz i dostęp do sieci dla odpowiedzi 401.
**Estimated effort:** Około 15 minut.
