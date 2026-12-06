# Sprawdzenia ręczne: approval-ttl

Wykonane 2026-12-06, po archiwizacji, na `main` po #30 i #31 (commit `79c0128`).

## 1.4 `APPROVAL_TTL_HOURS=1` z prawdziwym modelem

Aplikacja z `dist/` (`npm run build`), `PORT=3101`, `PERSISTENCE=postgres` (Postgres z `docker-compose.yml`), `MODEL=openai:gpt-4.1-mini`, `APPROVAL_TTL_HOURS=1`. Podsumowanie startu pokazuje `"APPROVAL_TTL_HOURS":1`.

Bez czekania godziny: instancja A przyjęła wiadomość i pokazała termin, potem instancja B na tej samej bazie, z zegarem procesu przesuniętym o +61 min (`node --import shift-clock.mjs`, nadpisuje `Date`), przyjęła decyzję. To jest wariant „z zegarem przestawionym w teście ręcznym” z planu.

```text
A  POST /v1/conversations/ttl-manual-1796581012/messages "Zwróć 250 zł dla T-1001, podwójne obciążenie"
   → tool_call, tool_result, tool_call, approval_required, done
A  GET  → request_refund {ticketId: T-1001, amountMinor: 25000}, ticketNow {open, 25000},
          expiresAt 2026-12-06T19:16:55.197Z (propozycja 18:16:55Z + 1 h), expired false
B  (zegar procesu 19:18:03Z)
B  GET  → expiresAt 2026-12-06T19:16:55.197Z, expired true
B  POST .../approvals/425deab3d38e842ee204592a064abf2c {"type":"approve"}, role support:agent,refund:approve
   → 409 {"error":{"code":"APPROVAL_EXPIRED","message":"Approval expired; the call was rejected"}}
B  GET  → pendingApprovals []
audit_events: jeden approval.decided {outcome: expired, decision: approve, toolName: request_refund}
ticket_refunds dla T-1001: 0; wpisy refund.*: 0
B  POST .../messages "Jaki jest status T-1001?" → 200, tool_call, tool_result, final, done
```

Wynik: zgodny z planem. Rozmowa po wygaśnięciu jest odblokowana.

Uwagi:

- Lokalna baza nie miała migracji `003_idempotency_created_at`, `004_tickets_refunds`, `005_audit_events`; pierwsza próba skończyła się `relation "tickets" does not exist`. Po `npm run db:setup` i `npm run db:seed` (`{"inserted":3}`) test przeszedł.
- Odpowiedź modelu po wygaśnięciu: „Wysłałem prośbę o zwrot 250 zł … zwrot wymaga ręcznej weryfikacji, więc musi go zatwierdzić pracownik”. Część o ręcznej weryfikacji odpowiada `EXPIRED_REJECT_MESSAGE`, ale „wysłałem prośbę” sugeruje, że coś czeka. To kwestia promptu, nie kodu.

## 2.2 Nazwy env, kodów błędów i pól z README istnieją w kodzie

Każdy identyfikator w backtickach z sekcji `### 1.4. Zwrot z zatwierdzeniem` README (linie 263–322, 52 nazwy, m.in. `APPROVAL_TTL_HOURS`, `APPROVAL_EXPIRED`, `EXPIRED_REJECT_MESSAGE`, `expiresAt`, `expired`, `toolCallId`, `ticketNow`, `refundIdFor`, `APPROVAL_PENDING`, `NO_PENDING_APPROVAL`) wyszukany w `src/` i `.env.example`: 52 znalezione, 0 brakujących. Ścieżka `src/agents/support/approval-ttl.ts` istnieje.

Wynik: zgodny z planem.
