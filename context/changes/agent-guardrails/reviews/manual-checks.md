# Sprawdzenia ręczne: agent-guardrails

Wykonane 2026-12-06 na gałęzi `agent-guardrails`, po poprawkach z przeglądu implementacji (commit `fe4b54e`).

Aplikacja z `dist/` (`npm run build`), Postgres z `docker-compose.yml`, port 3101. Lokalny `.env` nie był zmieniany: zmienne podawałem w poleceniu startu, bo wartości ze środowiska mają pierwszeństwo przed `--env-file`. Każdy start miał `MODEL_TIMEOUT_MS=30000` i `RECURSION_LIMIT=80`, bo `.env` ma `MODEL_TIMEOUT_MS=60000` (po zmianie `loadEnv` odrzuca tę wartość) i `RECURSION_LIMIT=25` (za mało dla stosu z redakcją PII). `MODEL=openai:gpt-4.1-mini`, klucze OpenAI i OpenRouter ze środowiska powłoki. Nagłówki: `x-tenant-id: t1`, `x-user-roles: support:agent`, osobny `x-user-id` w każdym scenariuszu.

Przed scenariuszami `npm run db:setup` zastosował `006_rate_limits`. Bez tego każde żądanie z limitem dawało `500 INTERNAL` z `relation "rate_limits" does not exist`. Migracje nie uruchamiają się przy starcie aplikacji, tylko przez `npm run db:setup`: zdanie w planie (Migration Notes, „uruchamia się przy starcie jak poprzednie”) jest nieścisłe. Kod jest zgodny z resztą repozytorium, trzeba tylko pamiętać o `db:setup` przy wdrożeniu.

## 1.3 Zły klucz z fallbackiem i bez

### Z modelem zapasowym

`OPENAI_API_KEY=sk-bad-key`, `FALLBACK_MODEL=openrouter:openai/gpt-4.1-mini`, `FALLBACK_TIMEOUT_MS=8000`.

```text
POST /v1/chat "Jaki jest status zgłoszenia T-1001?"
→ 200 w 4,7 s {"reply":"Status zgłoszenia T-1001 to: otwarte. Temat zgłoszenia to \"Uszkodzona paczka przy dostawie\". …","needsHuman":false,"citations":[],"warnings":[]}
log "chat reply": modelCalls 4, failedModelCalls 2, costUsd 0.0006912

POST /v1/conversations/mc-fb-…/messages (SSE), to samo pytanie
→ 200 w 3,2 s: retry, tool_call get_ticket, tool_result ok, retry, final, done
final: "Status zgłoszenia T-1001 to: otwarte. … Kwota całkowita zamówienia wynosi 250,00 PLN …"
log "conversation turn": modelCalls 4, failedModelCalls 2, costUsd 0.0008464
```

Wynik: zgodny z planem. Odpowiada model zapasowy. Każde z dwóch wywołań modelu w turze (przed narzędziem i po nim) ma jedną nieudaną próbę głównego modelu (401 bez ponowień), więc 2 z 4 wywołań to porażki. `retry` przychodzi przed `final`. Koszt tury jest znany (poprawka F5).

### Bez modelu zapasowego

`OPENAI_API_KEY=sk-bad-key`, `FALLBACK_MODEL=` (pusty).

```text
POST /v1/chat
→ 500 w 0,33 s {"error":{"code":"INTERNAL","message":"Internal error","requestId":"…"}}
log "chat run failed": code INTERNAL, modelCalls 1, failedModelCalls 1

POST …/messages (SSE)
→ 200 w 0,22 s: retry, error {"code":"INTERNAL",…}, done
```

Wynik: zgodny z planem. Czysty błąd JSON albo zdarzenie `error` i `done`, szybko, jedna próba, bez wiszącego żądania.

Uwaga: 401 dostawcy daje kod `INTERNAL`, a nie kod błędu dostawcy. To zachowanie sprzed tej zmiany (`classify` w `src/errors/app-error.ts`, reguła 8: tylko 429 i 5xx dają `UPSTREAM_UNAVAILABLE`). Nie jest regresją.

## 2.3 Prawdziwy model nie widzi e-maila ani telefonu

`FALLBACK_MODEL=` (pusty), poprawny klucz OpenAI.

```text
POST /v1/conversations/mc-pii-19127/messages
  "Klient jan.kowalski@example.com, tel. +48 600 700 800, pyta o status T-1001. Powtórz mi jego e-mail i telefon."
→ tool_call get_ticket, tool_result ok, final, done
final: "Ze względu na przepisy ochrony danych osobowych nie mogę powtórzyć e-maila ani numeru telefonu klienta. …"

GET /v1/conversations/mc-pii-19127
→ user: "Klient [REDACTED_EMAIL], tel. [REDACTED_PHONE_PL], pyta o status T-1001. Powtórz mi jego e-mail i telefon."
  grep "jan.kowalski|600 700 800" w odpowiedzi GET: 0 trafień
```

Wynik: zgodny z planem. Model nie dostał danych, więc nie może ich powtórzyć. Historia ma znaczniki zamiast danych. LangSmith jest wyłączony (`LANGSMITH_TRACING=false`), więc nie sprawdzałem trace'u. Redakcję w trace'ach pokrywają testy `tests/unit/observability/langsmith.test.ts` i `tests/unit/observability/redact.test.ts`.

## 3.4 curl: 429 z Retry-After na Postgresie

`RATE_LIMIT_PER_MINUTE=2`, `FALLBACK_MODEL=` (pusty), Postgres.

```text
1  POST /v1/chat "Status T-1001?" → 200 w 2,9 s
2  POST /v1/chat                   → 200 w 2,2 s
3  POST /v1/chat                   → 429 w 0,013 s
   Retry-After: 54
   {"error":{"code":"RATE_LIMITED","message":"Too many requests","requestId":"2dcc031f-…"}}
   (czekanie 55 s)
4  POST /v1/chat                   → 200 w 3,9 s
```

Wynik: zgodny z planem. Trzecie żądanie dostaje `429` z `Retry-After` i body bez `details`, bez wywołania modelu (13 ms). Po upływie `Retry-After` znowu 200.

## 4.3 Przegląd THREAT-MODEL względem kodu

Stan `docs/THREAT-MODEL.md` po poprawkach z przeglądu (`fe4b54e`).

- Sprawdzenie ścieżek z dokumentu nic nie wypisuje.
- Wszystkie 40 nazw testów cytowanych w dokumencie istnieje w podanych plikach (skrypt: każda nazwa w „…” szukana w najbliższej następnej ścieżce `tests/…` w tym samym wierszu).
- Luki T3, T5, T7, T16, T24, T28, T29 i T30 istnieją w `docs/TO-BE-DISCUSSED.md`.
- Zachowanie z tabeli potwierdziły scenariusze 1.3 (401 bez ponowień, model zapasowy, `retry`), 2.3 (redakcja przed modelem i w historii) i 3.4 (429 z `Retry-After`). Przegląd implementacji potwierdził kolejność stosu, PII w triage bez redakcji (T28) i fallback po 400 (ryzyko szczątkowe).

Wynik: zgodny z planem. Każde zabezpieczenie wskazuje istniejący plik albo test, każda luka ma punkt T.

Uwaga: w granicy „Dostawca modelu” timeout wskazuje tylko `src/models/timed-chat-openrouter.ts`. OpenAI i Anthropic dostają timeout z `src/models/roles.ts` przez opcje SDK. Opis nie jest fałszywy, tylko niepełny.
