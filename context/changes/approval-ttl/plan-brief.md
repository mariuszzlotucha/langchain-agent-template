# Wygasanie czekającego zatwierdzenia — Plan Brief

> Full plan: `context/changes/approval-ttl/plan.md`

## What & Why

Zwrot czekający na decyzję człowieka dziś czeka bez limitu, a decyzja po tygodniu opiera się na obrazie sprawy sprzed tygodnia (T23). Zatwierdzenie ma wygasać po `APPROVAL_TTL_HOURS`. Przy okazji audyt `approval.decided` po błędzie biegu ma mówić prawdę o tym, czy zwrot został zapisany (uwaga `ai-review` z PR #22).

## Starting Point

`ApprovalsService.decide` wznawia przerwanie HITL bez sprawdzania wieku, a każdy błąd biegu zapisuje jako `outcome: "failed"`, nawet gdy narzędzie zdążyło wykonać zwrot. Wiek przerwania można wziąć ze `StateSnapshot.createdAt` ostatniego checkpointu.

## Desired End State

Decyzja dla zatwierdzenia starszego niż 168 h (domyślnie) wznawia bieg z odrzuceniem, zapisuje audyt `expired` i zwraca `409 APPROVAL_EXPIRED`, a rozmowa przestaje być zablokowana. `GET` rozmowy pokazuje `expiresAt` i `expired`. Po błędzie biegu z zapisanym zwrotem audyt ma `applied` z `errorCode`.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
| --- | --- | --- |
| Termin | `APPROVAL_TTL_HOURS`, domyślnie 168, zakres 1–8760 | T23 opcja 2: tydzień obejmuje weekend i krótki urlop. |
| Wygasła decyzja | Wznowienie z odrzuceniem, audyt `expired`, 409 | Bez wznowienia rozmowa zostaje zablokowana na zawsze. |
| Kolejność w `decide` | Wygaśnięcie przed `canDecide` | Odrzucić może każdy, więc wymuszone odrzucenie nie omija uprawnień. |
| Nowa wiadomość przy wygasłym | Bez zmian, `409 APPROVAL_PENDING` | Ścieżka SSE bez drugiego biegu w jednym żądaniu. |
| Widoczność | `expiresAt` i `expired` w `GET` | Osoba zatwierdzająca widzi termin przed decyzją. |
| Chwila propozycji | `StateSnapshot.createdAt` (odpowiedź modelu tuż przed przerwaniem) | Jedyny zapisany czas; w czekającej rozmowie nic nie tworzy nowego checkpointu. |
| Outcome po błędzie | `applied` z `errorCode`, gdy zwrot zapisany | Audyt mówi prawdę o pieniądzach i nie gubi błędu. |

## Scope

**In scope:**
- env, kod `APPROVAL_EXPIRED`, `toolCallId` w `PendingApproval`
- wygaśnięcie w `decide`, termin w `GET`, outcome po błędzie
- testy jednostkowe i API, README, ADR 0004, T23, ustalenie

**Out of scope:**
- audyt `expired` przy usuwaniu rozmów (zadanie 11.17)
- auto-wygaszanie w SSE, zadanie w tle, metryka wieku zatwierdzeń

## Architecture / Approach

Jedna czysta funkcja `isApprovalExpired(proposedAt, now, ttlHours)` liczy wygaśnięcie dla `decide` i `GET`. Nowa `getPendingApprovalState` zwraca listę razem z `proposedAt` ze snapshotu; `getPendingApprovals` zostaje bez zmian. Wygasłe przerwanie idzie tą samą ścieżką wznowienia co zwykła decyzja (lease, ponowne sprawdzenie, timeout), tylko z wymuszonym odrzuceniem.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Wygaśnięcie i outcome po błędzie | Kod i testy obu zmian | `createdAt` w czasie systemowym, test liczy termin od odczytanego `createdAt` |
| 2. Dokumenty | README, ADR 0004, T23, ustalenie | — |

**Prerequisites:** S-06 na `main` (jest).
**Estimated effort:** jedna sesja, dwie fazy, diff rzędu 15–20 tys. znaków.

## Open Risks & Assumptions

- Zakładamy, że w czekającej rozmowie nic nie zapisuje nowego checkpointu. Gdyby coś zaczęło, termin przesunie się do przodu (bezpieczny kierunek).
- Istniejący test `failed` po błędzie zmienia oczekiwanie na `applied`. To zamierzona zmiana zachowania.

## Success Criteria (Summary)

- Decyzja po terminie nie wykonuje zwrotu, zostawia audyt `expired` i odblokowuje rozmowę.
- `GET` pokazuje termin ważności.
- Audyt po błędzie biegu zgadza się ze stanem ticketu.
