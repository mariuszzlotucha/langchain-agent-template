# Sprawdzenia ręczne: http-hardening-and-authz

Wykonane 2026-12-09 na gałęzi `http-hardening-and-authz` (commit `2bfe843`), po fazach automatycznych, przed przeglądem implementacji i PR.

Aplikacja z `dist/` (`npm run build`), `PERSISTENCE=memory`, `MODEL=openai:gpt-4.1-mini-2025-04-14`, `LANGSMITH_TRACING=false`, `METRICS_TOKEN` ustawiony. Instancja A na porcie 3111 bez `CORS_ALLOWED_ORIGINS`, instancja B na porcie 3112 z `CORS_ALLOWED_ORIGINS=http://localhost:5173`. Tożsamość w żądaniach: `authorization: Bearer <API_KEY>`, `x-tenant-id: t1`, `x-user-id: manual-1`.

Poniżej z nagłówków odpowiedzi pokazane są tylko te, których dotyczy zmiana.

## 4.4 Nagłówki bezpieczeństwa na 200, 401 i 404

```text
A  curl -i localhost:3111/v1/health
   HTTP/1.1 200 OK
   Cache-Control: no-store
   Content-Security-Policy: default-src 'none';frame-ancestors 'none'
   Cross-Origin-Resource-Policy: same-origin
   Referrer-Policy: no-referrer
   Strict-Transport-Security: max-age=31536000; includeSubDomains
   X-Content-Type-Options: nosniff
   X-Frame-Options: DENY
   Content-Type: application/json; charset=utf-8
   {"status":"ok"}

A  curl -i localhost:3111/v1/me            (bez klucza)
   HTTP/1.1 401 Unauthorized
   ten sam komplet siedmiu nagłówków
   {"error":{"code":"UNAUTHENTICATED","message":"Unauthenticated","requestId":"69cff243-…"}}

A  curl -i localhost:3111/v1/nope
   HTTP/1.1 404 Not Found
   ten sam komplet siedmiu nagłówków
   {"error":{"code":"NOT_FOUND","message":"Not found","requestId":"ff4645ee-…"}}
```

Wynik: zgodny z planem. Żadna z trzech odpowiedzi nie ma `X-Powered-By`.

## 4.5 `POST /v1/chat` bez roli i z rolą `support:agent`

```text
A  POST /v1/chat {"message":"Ile mam dni na zwrot towaru?"}, bez x-user-roles
   HTTP/1.1 403 Forbidden, komplet nagłówków
   {"error":{"code":"FORBIDDEN","message":"Forbidden","requestId":"c6e11fe8-…"}}

A  POST /v1/chat, to samo body, x-user-roles: support:agent
   HTTP/1.1 200 OK, Cache-Control: no-store, komplet nagłówków
   {"reply":"Nie znam dokładnej informacji o liczbie dni na zwrot towaru w naszej polityce.
     Proszę o kontakt z działem obsługi klienta, aby uzyskać szczegóły.",
    "needsHuman":true,"citations":[],"warnings":["NO_RELEVANT_CONTEXT"],
    "usage":{"modelCalls":3,"failedModelCalls":0,"inputTokens":1459,"outputTokens":109,…}}
```

Wynik: zgodny z planem. Odpowiedź pochodzi z prawdziwego modelu (3 wywołania).

Uwaga: `NO_RELEVANT_CONTEXT` wynika z `PERSISTENCE=memory`: indeks wektorowy w pamięci jest pusty, bo ta instancja nie ładuje bazy wiedzy. Nie dotyczy tej zmiany.

## 4.6 Strumień `POST /v1/conversations/c1/messages` z prawdziwym modelem

```text
A  curl -iN -X POST localhost:3111/v1/conversations/c1/messages
     x-user-roles: support:agent, {"message":"Jaki jest status zgłoszenia T-1001?"}
   HTTP/1.1 200 OK
   Cache-Control: no-cache, no-transform
   Content-Security-Policy: default-src 'none';frame-ancestors 'none'
   Cross-Origin-Resource-Policy: same-origin
   Referrer-Policy: no-referrer
   Strict-Transport-Security: max-age=31536000; includeSubDomains
   X-Content-Type-Options: nosniff
   X-Frame-Options: DENY
   Content-Type: text/event-stream; charset=utf-8

   zdarzenia: tool_call, tool_result, usage, final, done
   final: {"answer":"Status zgłoszenia T-1001 to \"open\" (otwarte).","citations":[],
           "needsHuman":false,"warnings":[]}
```

Wynik: zgodny z planem. Strumień dochodzi do `done`, ma nagłówki bezpieczeństwa i własne `cache-control`.

## 4.7 `GET /metrics` z tokenem

```text
A  curl -i localhost:3111/metrics -H "authorization: Bearer <METRICS_TOKEN>"
   HTTP/1.1 200 OK
   Cache-Control: no-store
   Content-Type: text/plain; version=0.0.4; charset=utf-8
   pozostałe sześć nagłówków bezpieczeństwa jak w 4.4

   etykiety route w metrykach HTTP:
     /v1/chat, /v1/conversations/:conversationId/messages, /v1/health, /v1/me, unmatched

A  curl localhost:3111/metrics                              → 401
A  curl localhost:3111/metrics -H "authorization: Bearer <API_KEY>" → 401
```

Wynik: zgodny z planem. Etykieta `route` ma wzorce tras albo `unmatched` (żądanie `/v1/nope`), nigdy surowy adres.

## 4.8 Preflight bez listy originów i z listą

```text
A  curl -i -X OPTIONS localhost:3111/v1/chat
     -H "origin: http://localhost:5173" -H "access-control-request-method: POST"
   HTTP/1.1 404 Not Found, bez nagłówków access-control-*
A  curl -i localhost:3111/v1/health -H "origin: http://localhost:5173"
   bez nagłówków access-control-*

B  ten sam preflight, z access-control-request-headers równym pełnej liście
   HTTP/1.1 204 No Content
   Access-Control-Allow-Origin: http://localhost:5173
   Vary: Origin
   Access-Control-Allow-Methods: GET,POST
   Access-Control-Allow-Headers: authorization,content-type,x-tenant-id,x-user-id,x-user-roles,idempotency-key,x-request-id
   Access-Control-Max-Age: 600
   Access-Control-Expose-Headers: x-request-id,retry-after

B  preflight z origin: https://evil.example
   HTTP/1.1 204 No Content
   Vary: Origin
   Access-Control-Allow-Methods, -Allow-Headers, -Max-Age i -Expose-Headers jak wyżej
   bez Access-Control-Allow-Origin

B  curl -i localhost:3112/v1/me -H "origin: http://localhost:5173"   (bez klucza)
   HTTP/1.1 401 Unauthorized
   Access-Control-Allow-Origin: http://localhost:5173
   Vary: Origin
   Access-Control-Expose-Headers: x-request-id,retry-after

B  curl -i localhost:3112/v1/health -H "origin: https://evil.example"
   HTTP/1.1 200 OK, Vary: Origin, bez Access-Control-Allow-Origin
```

Wynik: zgodny z planem. Log startu instancji B ma `"CORS_ALLOWED_ORIGINS":"http://localhost:5173"`.

Uwaga: origin spoza listy nie dostaje `Access-Control-Allow-Origin`, ale pakiet `cors` 2.8.6 dalej wysyła mu pozostałe nagłówki `Access-Control-*` (metody, nagłówki, `Max-Age`, `Expose-Headers`), a preflight kończy statusem 204. Przeglądarka i tak blokuje odczyt, bo decyduje `Access-Control-Allow-Origin`. README (sekcja 1.6) i ustalenie 121 opisują status 204; test `cors.test.ts` przypina brak `access-control-allow-origin`, nie status.

## 4.9 README, `THREAT-MODEL.md` i `ustalenia.md` zgadzają się z kodem

- Tabela dostępu w README (sekcja 1.6, 10 tras) zgadza się z dekoratorami: `@Public()` na klasie w `health.controller.ts:10` i `metrics.controller.ts:18`; `@AnyIdentity()` w `me.controller.ts:11`; `@RequireRole(ROLES.supportAgent)` w `chat.controller.ts:37`, `conversations.controller.ts:56,72,86` i `triage.controller.ts:31`; `@RequireRole(ROLES.supportLead)` w `triage.controller.ts:48`.
- Kolejność odmów 401 → 403 → 429 → 400, `403` na `/v1/chat` bez roli, lista nagłówków i opis CORS w README zgadzają się z odpowiedziami z punktów 4.4–4.8.
- `THREAT-MODEL.md`: wszystkie ścieżki `src/` i `tests/` ze zmienionych wierszy istnieją (25 plików), a oba cytowane testy macierzy istnieją pod tymi nazwami w `tests/unit/api/authz-matrix.test.ts`.
- `ustalenia.md`, wiersze 119–122: odnośniki `plik:linia` wskazują właściwe miejsca (`src/api/app.module.ts:52-55` to tablica `providers`, `src/api/configure-app.ts:41-47` to kolejność middleware, `src/api/common/sse/sse-writer.ts:51` to `Cache-Control` strumienia, `node_modules/@nestjs/platform-express/adapters/express-adapter.js:302-304` to `enableCors`).
- `grep -rnE "assert-role|public\.decorator" README.md docs/THREAT-MODEL.md docs/plan-implementacji/mapa-plikow.md` nic nie zwraca.

Wynik: zgodny z planem.

Uwaga: po przeglądzie implementacji (poprawki F1–F9) dwa odnośniki w ustaleniach 119 i 120 przesunęły się o kilka linii i zostały poprawione: `src/api/app.module.ts:52-55` i `tests/support/routes.ts:138`. Sprawdzenia 4.4–4.8 dotyczą zachowania HTTP, którego poprawki nie zmieniają; potwierdza to pełna bramka po poprawkach.
