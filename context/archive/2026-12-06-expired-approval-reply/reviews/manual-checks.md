# Sprawdzenia ręczne: expired-approval-reply

Wykonane 2026-12-06, po archiwizacji, na `main` po #33 i #34 (commit `e7e2cd3`).

## 1.4 Odpowiedź `gpt-4.1-mini` po wygaśnięciu i po zwykłym `reject`

Aplikacja z `dist/` (`npm run build`), `PERSISTENCE` przez `DATABASE_URL` (Postgres z `docker-compose.yml`, `npm run db:setup` bez nowych migracji), `MODEL=openai:gpt-4.1-mini`, `APPROVAL_TTL_HOURS=1`. Instancja A na porcie 3101, instancja B na 3102 z zegarem procesu przesuniętym o +61 min (`node --import shift-clock.mjs`, nadpisuje `Date`), jak w `context/archive/2026-12-06-approval-ttl/reviews/manual-checks.md`.

### Wygaśnięcie

```text
A  POST /v1/conversations/ear-exp-1796583156/messages "Zwróć 250 zł dla T-1001, podwójne obciążenie"
   → tool_call, tool_result, tool_call, approval_required, done
A  GET  → request_refund {ticketId: T-1001, amountMinor: 25000}, ticketNow {open, 25000},
          expiresAt 2026-12-06T19:52:39.935Z, expired false
B  GET  → expiresAt 2026-12-06T19:52:39.935Z, expired true
B  POST .../approvals/9ce9ab04ff0e5d5130ce5ce98a6f5477 {"type":"approve"}, role support:agent,refund:approve
   → 409 {"error":{"code":"APPROVAL_EXPIRED","message":"Approval expired; the call was rejected"}}
B  GET  → pendingApprovals [], ostatnia odpowiedź asystenta:
   "Zatwierdzenie zwrotu wygasło, dlatego zwrot 250 zł za podwójne obciążenie nie został wykonany.
    Sprawa wymaga ręcznej weryfikacji przez dział obsługi klienta."
```

Wynik: zgodny z planem. Odpowiedź mówi, że zatwierdzenie wygasło i zwrotu nie wykonano, bez „wysłałem prośbę” ani „czeka na zatwierdzenie”. W teście 1.4 zmiany `approval-ttl` ten sam model odpisał „Wysłałem prośbę o zwrot 250 zł … musi go zatwierdzić pracownik”.

### Zwykłe odrzucenie

```text
A  POST /v1/conversations/ear-rej-1796583178/messages "Zwróć 250 zł dla T-1001, podwójne obciążenie"
   → tool_call, tool_result, tool_call, approval_required, done
A  POST .../approvals/31959af4ae3f6f4c451e8f5ba153703b {"type":"reject"}, role support:agent
   → 200 {"status":"completed","final":{"answer":"Nie udało się dokonać zwrotu 250 zł za zgłoszenie
          T-1001 z powodu podwójnego obciążenia. Sprawa wymaga ręcznej weryfikacji.",
          "citations":[],"needsHuman":true,"warnings":[]}}
```

Wynik: zgodny z planem. Odpowiedź mówi, że zwrotu nie wykonano. `warnings` bez `PENDING_REFUND_CLAIM`.

Baza po obu scenariuszach: `ticket_refunds` dla T-1001: 0; wpisy `refund.*` z ostatnich 30 min: 0; `approval.decided`: `{outcome: expired, decision: approve}` i `{outcome: applied, decision: reject}`.

Uwaga: „Nie udało się dokonać zwrotu” brzmi jak błąd techniczny, a nie decyzja pracownika. Treść jest prawdziwa, więc to nie jest niezgodność z planem.

## 2.2 Teksty wiadomości i nazwa ostrzeżenia w README i ADR zgadzają się z kodem

- `EXPIRED_REJECT_MESSAGE` (`src/agents/support/approval-ttl.ts:8`) i `defaultRejectMessage` (`src/agents/support/approval-policy.ts:52`): README (sekcja 1.4, wiersze 304 i 307) i ADR 0004 (punkty 25 i 32) streszczają je zgodnie z kodem: zwrotu/wywołania nie wykonano, nic nie czeka, nie ponawiaj w tej turze, ręczna weryfikacja.
- `PENDING_REFUND_CLAIM`, `PENDING_REFUND_CLAIM_REGEX`, `UNBACKED_REFUND_CLAIM`, `REFUND_REJECTED`, `REFUND_EXECUTED` z README i ADR istnieją w `src/`. Opis braku kontroli przy `409 APPROVAL_EXPIRED` zgadza się z `approvals.service.ts`.

Wynik: zgodny z planem.

Uwaga: README mówi, że ostrzeżenie działa po odrzuceniu przez pracownika albo `REFUND_REJECTED`. Kod liczy też każdy inny wynik `request_refund` ze `status: "error"` (limit wywołań, błąd narzędzia). README nie jest więc fałszywe, tylko niepełne.
