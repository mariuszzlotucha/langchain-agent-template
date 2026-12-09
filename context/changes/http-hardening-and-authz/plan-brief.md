# Nagłówki bezpieczeństwa i macierz autoryzacji tras — Plan Brief

> Full plan: `context/changes/http-hardening-and-authz/plan.md`

## What & Why

Wycinek S-29 (MS-19) zamyka granicę HTTP. Każda trasa deklaruje, kto może ją wołać, a test-macierz sam wylicza trasy i sprawdza dla każdej: brak tożsamości, brak roli i cudzy tenant. Każda odpowiedź dostaje nagłówki bezpieczeństwa i jawną politykę CORS. Bez tego nowa trasa z kolejnego wycinka może wejść bez kontroli dostępu i nikt tego nie zauważy.

## Starting Point

Tożsamość sprawdza globalny `ApiKeyIdentityGuard`, ale role sprawdzają serwisy przez `assertRole`, więc z kodu trasy nie widać wymaganej roli. `POST /v1/chat` nie sprawdza roli wcale. Aplikacja nie ustawia nagłówków bezpieczeństwa ani CORS, a testy izolacji tenantów są rozproszone i nie obejmują każdej trasy.

## Desired End State

Żądanie bez tożsamości dostaje 401, bez wymaganej roli 403, a po zasób cudzego tenanta taką samą odpowiedź jak po zasób, którego nie ma. Dotyczy to każdej z 10 tras i każdej trasy dodanej później: kontroler bez deklaracji dostępu, bez wiersza w tabeli dostępu testu albo bez fixtury wywala test z nazwą trasy. Każda odpowiedź, także błąd, strumień SSE i `/metrics`, ma nagłówki bezpieczeństwa. CORS jest wyłączony, dopóki ktoś nie wpisze originów do `CORS_ALLOWED_ORIGINS`.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
|---|---|---|
| Znaczenie „cudzego tenanta” | Izolacja danych: odpowiedź dla `t2` z identyfikatorami `t1` równa odpowiedzi dla zasobu, którego nie ma | Klucz API jest jeden i ufa każdemu `x-tenant-id`, więc odmowa 403 wymagałaby nowego modelu kluczy. |
| Miejsce egzekwowania ról | Dekoratory `@Public()`, `@AnyIdentity()`, `@RequireRole(rola)` i globalny `RolesGuard`; `assertRole` znika z serwisów | Rola stoi przy trasie i da się ją odczytać z metadanych. |
| Oczekiwany dostęp w macierzy | Tabela trasa → dostęp przypięta w teście, porównywana z deklaracjami w obie strony | Macierz czytająca rolę z kodu nie wykryłaby źle zadeklarowanej roli (przegląd planu, F1). |
| Kolejność odmów | 401 → 403 → 429 → 400 (dziś 429 jest przed 403) | Guarda globalnego nie da się zapomnieć na nowej trasie, a żądanie bez roli nie zużywa limitu. |
| Rola dla `POST /v1/chat` | `support:agent` | Jedna reguła dla wszystkich tras z modelem; zgodne z zasadą 12 w README. |
| Trasa bez deklaracji dostępu | 500 `INTERNAL` z guarda i czerwony test macierzy | Zamknięte domyślnie przy małym kodzie, bez drugiego mechanizmu przy starcie. |
| Źródło nagłówków | `helmet` 9.0.0 przypięty dokładnie, CSP `default-src 'none';frame-ancestors 'none'`, do tego `Cache-Control: no-store` | Znany, utrzymywany zestaw, którego szuka recenzent i skaner. |
| CORS | Lista originów w env, domyślnie pusta; origin spoza listy nie dostaje nagłówków, ale serwer go nie odrzuca | Standardowe zachowanie pakietu `cors`; uwierzytelnianie idzie nagłówkiem, bez ciasteczek. |

## Scope

**In scope:**
- Dekoratory dostępu, `RolesGuard`, deklaracje na wszystkich kontrolerach, usunięcie `assertRole`.
- Wykrywanie tras w `tests/support/` i test `authz-matrix`.
- `helmet`, `Cache-Control: no-store`, `CORS_ALLOWED_ORIGINS`, testy nagłówków i CORS.
- README, `THREAT-MODEL.md`, Tech Stack, `ustalenia.md`, `.env.example`.

**Out of scope:**
- Przypinanie klucza API do tenanta, JWT, wiele kluczy.
- Kolumna „inny użytkownik tego samego tenanta” w macierzy.
- Odmowa 403 dla obcego `Origin`, wymóg `https` dla originów, wzorce originów, CORS z ciasteczkami.
- Sprawdzanie deklaracji przy starcie aplikacji; macierz na Postgresie.
- Zabezpieczenia LangGraph Studio, SAST i skan sekretów (S-30), mapa OWASP LLM (S-31).

## Architecture / Approach

Jeden klucz metadanych niesie deklarację dostępu trasy (`public`, `identity` albo `role`). Czytają go dwa globalne guardy, w tej kolejności: guard tożsamości (401) i guard ról (403, a przy braku deklaracji 500). Test macierzy bierze listę tras z dwóch źródeł, które muszą się zgadzać: z metadanych kontrolerów Nest i z routera Express. Oczekiwany dostęp bierze z własnej tabeli, nie z kodu. Nagłówki i CORS to middleware w `configureApp`, w kolejności: metryki → `helmet` i `no-store` → CORS → parser JSON, żeby objąć też 413, 404 i preflight.

## Phases at a Glance

| Phase | What it delivers | Key risk |
|---|---|---|
| 1. Deklaratywny dostęp i guard ról | Rola przy trasie, 403 przed 429, `support:agent` na `/v1/chat` | Zmiana kolejności odmów rusza testy i opis z `token-budgets` |
| 2. Macierz autoryzacji tras | Test, który obejmuje każdą trasę automatycznie | Kolumna cudzego tenanta przechodzi „na pusto”, gdy fixtura nie utworzy zasobu |
| 3. Nagłówki bezpieczeństwa i CORS | `helmet`, `no-store`, CORS z listy w env | Nagłówki psują SSE albo `/metrics`; `helmet` 9.0.0 jest świeżym wydaniem |
| 4. Dokumentacja i sprawdzenie ręczne | Dokumenty zgodne z kodem, wyniki `curl -i` | Dokumenty wskazują usunięte pliki |

**Prerequisites:** Node z `.nvmrc` (`nvm use`), Docker dla `npm run test:integration`, klucz jednego dostawcy modelu do sprawdzenia ręcznego, dostęp do rejestru npm dla `helmet`.
**Estimated effort:** około 2 sesji, 4 fazy, jeden przebieg `/goal`.

## Open Risks & Assumptions

- `helmet` 9.0.0 wyszedł 2026-12-08, dzień przed planem. Przegląd planu przeczytał źródło paczki: zero zależności, wartości domyślne jak w v8, opcje z planu istnieją. Wersji 8.3.1 nie sprawdzano.
- Założenie: kolejność dwóch `APP_GUARD` wynika z kolejności w `providers`. Faza 1 ma test, który to potwierdza.
- Zmiana łamiąca dla klientów `/v1/chat` bez `x-user-roles: support:agent`.
- Wartości `CORS_ALLOWED_ORIGINS` dla produkcji czekają na T5; do tego czasu API jest tylko dla serwerów.
- Wykrywanie tras czyta `router.stack` Express 5 i nazwy handlerów nadawane przez Nest. Podbicie Nest albo Express może zmienić ten kształt; wtedy test wykrywania wywali się głośno, nie po cichu.

## Success Criteria (Summary)

- Na żadnej trasie żądanie bez tożsamości, bez roli albo po cudzy zasób nie dostaje danych ani nie zmienia stanu, co dowodzi jeden test obejmujący wszystkie trasy.
- Nowa trasa bez deklaracji dostępu, bez wiersza w tabeli dostępu albo bez fixtury daje czerwony test z nazwą trasy.
- `curl -i` na dowolną odpowiedź pokazuje nagłówki bezpieczeństwa, a strumień SSE i `/metrics` działają jak przed zmianą.
