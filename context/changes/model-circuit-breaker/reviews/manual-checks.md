# Sprawdzenia ręczne: model-circuit-breaker

Wykonane 2026-12-08 na gałęzi `model-circuit-breaker` (commit `da1b0f7`), przed przeglądem implementacji i PR.

## Środowisko

Aplikacja z `dist/` (`npm run build`), uruchomiona bez `.env` i bez zmiennych powłoki (`env -i`), żeby klucze i ślady LangSmith nie brały udziału w teście:

```text
NODE_ENV=development PORT=3111 PERSISTENCE=memory
MODEL=openai:gpt-4.1-mini-2025-04-14  OPENAI_API_KEY=sk-mock-000
OPENAI_BASE_URL=http://127.0.0.1:4111/v1
EMBEDDING_MODEL=openai:text-embedding-3-small EMBEDDING_DIMENSIONS=1536
API_KEY, REDACTION_HMAC_SECRET, METRICS_TOKEN: po 32 znaki
LANGSMITH_TRACING=false   FALLBACK_MODEL: nieustawiony
CIRCUIT_FAILURE_THRESHOLD=2 CIRCUIT_OPEN_MS=10000
node --enable-source-maps dist/api/main.js
```

Atrapa dostawcy: serwer `node:http` na `127.0.0.1:4111` poza repozytorium. Na każde `POST` zwraca 503 (tryb `503`) albo nie odpowiada (tryb `hang`), liczy żądania na ścieżkę i podaje licznik pod `GET /hits`.

Żądania: `curl` z nagłówkami `authorization: Bearer <API_KEY>`, `x-tenant-id: t-manual`, `x-user-id: u-manual`, `x-user-roles: support:agent`, ciało `{"message":"Cześć"}`.

## 2.3 Atrapa zwraca 503: trzecie żądanie bez trafienia w atrapę

```text
POST /v1/chat #1 → 503 UPSTREAM_UNAVAILABLE, 1,82 s, bez Retry-After   /hits: /v1/chat/completions 3
POST /v1/chat #2 → 503 UPSTREAM_UNAVAILABLE, 1,30 s, bez Retry-After   /hits: 6
POST /v1/chat #3 → 503 UPSTREAM_UNAVAILABLE, 0,018 s, bez Retry-After  /hits: 6

GET /metrics → circuit_breaker_transitions_total{label="primary",to="open"} 1
log → {"level":40,"label":"primary","to":"open","msg":"model circuit transition"}
```

Ciało trzeciej odpowiedzi: `{"error":{"code":"UPSTREAM_UNAVAILABLE","message":"Upstream service unavailable","requestId":"…"}}`, takie samo jak przy błędzie dostawcy.

Wynik: zgodny z planem. Wpis przejścia ma tylko `label` i `to`, bez treści błędu.

## 2.4 Po `CIRCUIT_OPEN_MS` żądanie próbne trafia w atrapę

```text
(11 s po otwarciu)
POST /v1/chat #4 → 503 UPSTREAM_UNAVAILABLE, 1,65 s   /hits: 9
GET /metrics →
  circuit_breaker_transitions_total{label="primary",to="open"} 2
  circuit_breaker_transitions_total{label="primary",to="half_open"} 1
log → level 30 {"label":"primary","to":"half_open"}, potem level 40 {"label":"primary","to":"open"}
POST /v1/chat #5 (zaraz po próbie) → 503, 0,011 s   /hits: 9
```

Wynik: zgodny z planem. Próba to jedno wywołanie modelu z 3 próbami (3 trafienia); po jej porażce obwód znów odcina model.

## 2.5 Atrapa wisi, `MODEL_TIMEOUT_MS=1000`

Restart aplikacji z `MODEL_TIMEOUT_MS=1000 RUN_TIMEOUT_MS=10000`, atrapa w trybie `hang`.

```text
POST /v1/chat #1 → 504 RUN_TIMEOUT, 1,07 s            /hits: 1
POST /v1/chat #2 → 504 RUN_TIMEOUT, 1,02 s            /hits: 2
POST /v1/chat #3 → 503 UPSTREAM_UNAVAILABLE, 0,013 s  /hits: 2
GET /metrics → circuit_breaker_transitions_total{label="primary",to="open"} 1
```

Wynik: zgodny z planem. Timeout modelu u OpenAI to jedno trafienie na żądanie (bez ponowień) i liczy się jako porażka obwodu.

## 2.6 Rozmowa przez SSE przy otwartym obwodzie

Przy otwartym obwodzie, w obu trybach atrapy (`POST /v1/conversations/c-manual-1/messages` i `c-manual-2`, `curl -N`):

```text
event: error
id: 1
data: {"code":"UPSTREAM_UNAVAILABLE","message":"Upstream service unavailable","requestId":"…"}

event: done
id: 2
data: {}
```

`/hits` bez zmian (6 w trybie `503`, 2 w trybie `hang`).

Wynik: zgodny z planem. Nie ma `event: retry`. Obwód otwarty przez `/v1/chat` odcina też rozmowy.

Uwaga: na commicie `da1b0f7` każde żądanie odrzucone przez otwarty obwód zostawiało w logu wpis `AppExceptionFilter` na poziomie `error` ze stosem (`MiddlewareError`, „Circuit open: primary: Circuit open: primary”), tak jak każdy inny błąd 5xx. Przy długiej awarii to jeden wpis `error` na żądanie. Poprawione po przeglądzie implementacji (F8), sprawdzenie niżej.

## Po przeglądzie implementacji: odrzucone połączenie (F1) i log odrzuceń (F8)

Drzewo robocze z poprawkami z przeglądu (F1–F8) na `da1b0f7`, ta sama konfiguracja, ale pod `OPENAI_BASE_URL` nic nie słucha (port 4111 zamknięty). Przed poprawką F1 takie żądanie kończyło się kodem `INTERNAL` (500) i nie liczyło się dla obwodu.

```text
POST /v1/chat #1 → 503 UPSTREAM_UNAVAILABLE, 1,61 s
POST /v1/chat #2 → 503 UPSTREAM_UNAVAILABLE, 1,34 s
POST /v1/chat #3 → 503 UPSTREAM_UNAVAILABLE, 0,015 s
GET /metrics → circuit_breaker_transitions_total{label="primary",to="open"} 1
log:
  level 50 AppExceptionFilter {err, code: UPSTREAM_UNAVAILABLE} "request failed"            (#1)
  level 40 {label: primary, to: open} "model circuit transition"
  level 50 AppExceptionFilter {err, code: UPSTREAM_UNAVAILABLE} "request failed"            (#2)
  level 40 AppExceptionFilter {code: UPSTREAM_UNAVAILABLE, requestId} "request rejected: model circuit open"  (#3)
```

Wynik: zgodny z poprawką. Brak połączenia z dostawcą otwiera obwód, a żądanie odrzucone przez otwarty obwód zostawia jeden wpis `warn` bez błędu i stosu.

## 3.3 Zadanie 11.10, README i `THREAT-MODEL.md` zgadzają się z kodem

Porównanie dokumentów z kodem po fazie 2 i po poprawkach z przeglądu:

- **Predykat porażki.** README (zasada 4), `THREAT-MODEL.md` (wiersz „Awaria dostawcy modelu”), `.env.example` i zadanie 11.10 mówią: 429, 5xx, błąd połączenia, timeout modelu; 4xx poza 429 i przerwany bieg są neutralne. Kod: `isModelFailure` w `src/middleware/circuit-breaker.ts` i reguły 5 i 7 w `src/errors/app-error.ts`. Na `da1b0f7` zdanie o błędzie połączenia i o 429/5xx było prawdziwe tylko dla części dostawców (przegląd, F1); po poprawce zgadza się dla OpenAI, Anthropic i OpenRoutera, co przypina `tests/unit/models/provider-failures.test.ts`.
- **Miejsce w stosie.** README (punkt 5 i „Stan w kodzie”), `etap-05-agent.md` i zadanie 11.10: `CircuitBreaker` między `modelFallbackMiddleware` a `modelRetryMiddleware`, tylko gdy agent ma `circuit`. Kod: `createSupportMiddlewareStack` w `src/middleware/stack.ts`, test „puts the circuit breaker between the fallback and model retry…” w `tests/unit/middleware/stack.test.ts`.
- **Nazwy testów.** Trzy nazwy z `THREAT-MODEL.md` (RF13, fallback, timeouty) i dwie z ustalenia 113 występują w plikach testów dokładnie raz, co do znaku.
- **Zmienne.** `CIRCUIT_FAILURE_THRESHOLD` (1–20, domyślnie 3) i `CIRCUIT_OPEN_MS` (od 1000, domyślnie 30000) w README, `.env.example` i 11.10 zgadzają się z `src/config/env.ts`.
- **Zadanie 11.10.** Po poprawce F6 nie ma już `SupportMiddlewareDeps`, testu „1001 ms” ani niepełnej listy testów; opisuje okresy obwodu, `CircuitLabel`, cofnięty zegar i log odrzuceń. Zadanie 11.27 nie każe już zmieniać logu w `circuit-breaker.ts`.

Wynik: zgodny z planem po poprawkach F1 i F6 z przeglądu implementacji.
