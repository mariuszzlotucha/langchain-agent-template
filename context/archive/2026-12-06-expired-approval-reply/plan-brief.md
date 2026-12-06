# Prawdziwa odpowiedź po odrzuceniu zwrotu — Plan Brief

> Full plan: `context/changes/expired-approval-reply/plan.md`

## What & Why

Po odrzuceniu zwrotu model ma powiedzieć prawdę: zwrotu nie wykonano, sprawa wymaga ręcznej weryfikacji. W teście ręcznym 1.4 zmiany `approval-ttl` `gpt-4.1-mini` po wygaśnięciu odpisał „Wysłałem prośbę o zwrot 250 zł … musi go zatwierdzić pracownik”, choć nic nie czekało i nic nie wysłano.

## Starting Point

HITL przekazuje modelowi tekst odrzucenia dosłownie jako `ToolMessage` ze `status: "error"`. `EXPIRED_REJECT_MESSAGE` i `defaultRejectMessage` mówią tylko „sprawa wymaga ręcznej weryfikacji”. Prompt nie zakazuje „czeka/wysłałem”, a `finalize.ts` łapie tylko fałszywe „zwrot wykonany” (`UNBACKED_REFUND_CLAIM`). Framework evali nie istnieje.

## Desired End State

Obie wiadomości odrzucenia mówią wprost, że nic nie wykonano i nic nie czeka. Prompt ma regułę dla każdego odrzucenia `request_refund`. Odpowiedź, która po odrzuceniu mówi „wysłałem prośbę” albo „czeka na zatwierdzenie”, dostaje `PENDING_REFUND_CLAIM` i `needsHuman: true`.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
| --- | --- | --- |
| Zakres | Każde odrzucenie: wygaśnięcie, domyślne, własny `message` | Ta sama luka jest w `defaultRejectMessage` i w wiadomości pracownika. |
| Bezpiecznik | `PENDING_REFUND_CLAIM` + `needsHuman`, odpowiedź bez zmian | Deterministyczny, testowalny bez sieci, wzorzec `UNBACKED_REFUND_CLAIM`. |
| Kiedy kontrola działa | Tylko po odrzuconym `request_refund` (`status: "error"` albo `REFUND_REJECTED`) bez `REFUND_EXECUTED` | Wtedy każde „czeka” jest fałszem; objaśnienia polityki z bazy wiedzy nie trafiają. |
| Sprawdzenie modelu | Testy Vitest + ręczny test z `gpt-4.1-mini` | Evali nie ma (8.x, 11.19), a planowany dataset nie wznawia biegu po przerwaniu. |
| Treść `EXPIRED_REJECT_MESSAGE` | Jawny wynik („zwrot nie został wykonany, nic nie czeka”) i gotowe zdanie dla pracownika | Model dostaje fakt zamiast interpretować „ręczną weryfikację”. |

## Scope

**In scope:**
- `EXPIRED_REJECT_MESSAGE`, `defaultRejectMessage`, reguła odrzucenia w `SUPPORT_SYSTEM_PROMPT`
- `PENDING_REFUND_CLAIM` w `finalize.ts`
- Testy jednostkowe i grafu, README, ADR 0004

**Out of scope:**
- Framework evali, skrypt z prawdziwym modelem
- Podmiana odpowiedzi modelu na stały tekst
- Zmiana wiadomości własnej pracownika (idzie dosłownie, zadanie 11.24)

## Architecture / Approach

Trzy warstwy: fakt w wiadomości odrzucenia (co model dostaje), reguła w prompcie (obejmuje też własny `message` pracownika), kontrola w `withTurnChecks` (pilnuje wyniku niezależnie od modelu).

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Teksty, prompt i bezpiecznik | Nowe teksty, reguła, `PENDING_REFUND_CLAIM`, testy | Regex za wąski (przepuści inne sformułowanie) albo za szeroki |
| 2. Dokumenty | README i ADR 0004 zgodne z kodem | — |

**Prerequisites:** `approval-ttl` w `main` (jest, #30).
**Estimated effort:** jedna krótka sesja, 2 fazy.

## Open Risks & Assumptions

- Model może użyć sformułowania spoza regexu; ręczny test sprawdza tylko jedną próbkę.
- Przy wygaśnięciu kontrola nie działa: `409 APPROVAL_EXPIRED` powstaje przed `finalizeSupportAnswer`, a odpowiedź modelu zostaje w historii rozmowy bez flagi.
- Regex świadomie trafia też w radę „kierownik musi go zatwierdzić” po odrzuceniu (tylko `needsHuman`).
- Prompt zostaje po angielsku; skuteczność reguły dla `gpt-4.1-mini` potwierdza dopiero test ręczny.

## Success Criteria (Summary)

- Po wygaśnięciu i po zwykłym odrzuceniu pracownik czyta, że zwrotu nie wykonano i sprawa wymaga ręcznej weryfikacji.
- Fałszywe „wysłałem prośbę” / „czeka na zatwierdzenie” po zwykłym odrzuceniu trafia do człowieka (`needsHuman: true`). Przy wygaśnięciu (`409`, bez `final`) chronią tylko tekst wiadomości i prompt.
