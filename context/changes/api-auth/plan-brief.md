# Klucz API i tożsamość z guarda (S-09) — Plan Brief

> Full plan: `context/changes/api-auth/plan.md`

## What & Why

Żądanie do endpointów rozmowy bez klucza API dostaje `401`. Tożsamość z guarda (`userIdHash` z `hmacId`) zastępuje `DEMO_USER_ID_HASH` w kontekście narzędzi i w metadanych biegu. To zadanie 7.2, przeniesione przed pierwszy endpoint rozmowy (S-03). Bez tożsamości `GET` rozmowy pokazałby ją każdemu, kto zna identyfikator, a zwrot mógłby zatwierdzić każdy.

## Starting Point

`POST /v1/chat` odpowiada bez uwierzytelnienia. `ChatService` podaje agentowi stały kontekst `demoToolContext(DEMO_TENANT_ID)` z `DEMO_USER_ID_HASH = h_000…0`. `buildSupportRunConfig` już przenosi `tenantId` i `userIdHash` do metadanych biegu, a `hmacId` istnieje, ale nikt go nie woła.

## Desired End State

Każda trasa poza `health` i `ready` wymaga `authorization: Bearer <API_KEY>` oraz nagłówków `x-tenant-id` i `x-user-id`. Opcjonalny jest `x-user-roles`. Każdy błąd daje to samo `401 UNAUTHENTICATED`. `GET /v1/me` pokazuje `{ tenantId, userIdHash, roles }`. Biegi agenta niosą tenant z nagłówka i `userIdHash = hmacId(userId)`. Kontekstu demo nie ma w `src/`.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
| --- | --- | --- |
| Zasięg guarda | Globalny `APP_GUARD`, `@Public()` na health i ready | Domyślnie zamknięty: endpoint z S-03 i S-06 nie zostanie przypadkiem otwarty. |
| Źródło tożsamości | Pełne 7.2: `x-tenant-id`, `x-user-id`, `x-user-roles` | Zadanie 10.3 i S-06 dostaną role bez zmiany kontraktu guarda. |
| Kontekst demo | Usunięty. `DEMO_TENANT_ID` zmienia nazwę na `SEED_TENANT_ID` | Zmienna służy już tylko do seedu, a nic nie udaje tożsamości. |
| `assertRole` i `/v1/me` | Oba teraz | Zgodnie z 7.2. `/v1/me` sprawdza guard curlem bez kosztu modelu. |
| Porównanie klucza | `timingSafeEqual` na SHA-256 obu wartości | Długość klucza nie wycieka, a różne długości nie rzucają wyjątku. |
| Brak `x-user-roles` | `roles: []` | Role są potrzebne dopiero w 10.3. Pusta lista oznacza brak uprawnień. |
| Inny tenant niż seed | `TICKET_NOT_FOUND` | Izolacja tenantów zostaje widoczna i sprawdzona testem. |

## Scope

**In scope:**
- `Identity`, `ROLES`, `hasRole` w `src/domain/identity.ts`
- `ApiKeyIdentityGuard`, `@Public()`, `@CurrentIdentity()`, `assertRole`, `GET /v1/me`
- `toolContextFor(identity, requestId)` zamiast `demoToolContext`, czat z tożsamością z guarda
- `authHeaders()`, `TEST_IDENTITY`, testy guarda i metadanych biegu

**Out of scope:**
- Sprawdzanie ról na endpointach i w narzędziach, `roles` w `ToolContext` (10.3)
- `thread_id` z `userIdHash` (S-03, S-04), limit żądań (S-10), idempotencja (S-06)
- JWT, wiele kluczy, rotacja, klucz per tenant

## Architecture / Approach

Guard w `src/api/common/auth/` sprawdza klucz i nagłówki, liczy `userIdHash` przez `hmacId` i ustawia `request.identity: Identity`. Typ `Identity` jest w domenie bez frameworka. `ChatController` bierze tożsamość przez `@CurrentIdentity()`, a `ChatService` buduje z niej `toolContextFor(identity, requestId)`. Dalej, bez zmian, `buildSupportRunConfig` niesie `tenantId` i `userIdHash` do metadanych LangSmith.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Guard i tożsamość na wejściu | 401 bez klucza, publiczne health, `GET /v1/me`, `assertRole`, `authHeaders()` | Kontroler testowy filtra i testy czatu dostaną 401, jeśli nie dostaną `@Public()` albo nagłówków |
| 2. Tożsamość w biegu agenta | Kontekst i metadane z guarda, `SEED_TENANT_ID`, `TEST_IDENTITY` | Wiele testów używa `TEST_CONTEXT` i `DEMO_USER_ID_HASH`, a zmiana dotyka ich naraz |

**Prerequisites:** S-02 zrobione (agent z `get_ticket`), gałąź `api-auth` od `main`.
**Estimated effort:** ~1 sesja, 2 fazy, 2 commity.

## Open Risks & Assumptions

- Lokalne `.env` z własnym `DEMO_TENANT_ID` po cichu wraca do `t1`, aż zmienna zmieni nazwę. Opisane w Migration Notes.
- Klienci `curl` i skrypty muszą wysyłać trzy nagłówki. README nie opisuje jeszcze `/v1/chat`, więc nie wymaga zmian.

## Success Criteria (Summary)

- `POST /v1/chat` bez klucza albo ze złą tożsamością dostaje `401` z identycznym body, a model nie jest wołany.
- Metadane biegów agenta mają `tenantId` z nagłówka i `userIdHash` z `hmacId`, nie `h_000…0`.
- Bramka `npm run typecheck && npm run lint && npm test` jest zielona po każdej fazie.
