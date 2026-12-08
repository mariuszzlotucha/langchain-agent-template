# Budżety tokenów na bieg i na tenanta na dzień — Plan Brief

> Full plan: `context/changes/token-budgets/plan.md`

## What & Why

Agent obsługi dostaje dwa ograniczenia kosztu (S-12, zadanie 11.11). Budżet biegu kończy turę, która zużyła za dużo tokenów, zanim pętla model–narzędzie zużyje ich więcej. Dzienny budżet tenanta odmawia nowej pracy tenantowi, który w danym dniu UTC przekroczył próg. Dziś koszt ograniczają tylko limit wywołań modelu, limit narzędzi i limit żądań na minutę.

## Starting Point

Stos agenta (`src/middleware/stack.ts`) nie liczy tokenów. Zużycie każdego wywołania modelu liczy `RunUsageCollector` w 4 ścieżkach API, ale nie zna tenanta i nic nie zapisuje do bazy. `RateLimitGuard` z licznikiem w Postgresie jest gotowym wzorcem dla guarda, portu i migracji. Specyfikacja 11.11 opisuje kilka elementów, których w kodzie nie ma (`GUARDRAIL_TEXTS`, `GUARD_MESSAGE_NAMES`, `createTracing(env, extraHandlers)`, `createTestCore`).

## Desired End State

Bieg, w którym odpowiedzi modelu agenta zużyły co najmniej `RUN_TOKEN_BUDGET` tokenów (domyślnie 60 000), kończy się stałym tekstem o przekazaniu sprawy konsultantowi, z `needsHuman: true` i ostrzeżeniem `RUN_TOKEN_BUDGET`. Kolejna tura w tej samej rozmowie działa normalnie, dopóki sama historia rozmowy mieści się w budżecie; potem tury z narzędziami kończą się tekstem o zbyt długiej rozmowie. Każde wywołanie modelu z API dopisuje tokeny do tabeli `usage_daily`. Przy włączonym `TENANT_DAILY_TOKEN_BUDGET` tenant po przekroczeniu progu dostaje 429 `BUDGET_EXCEEDED` z `Retry-After` do północy UTC na trasach zaczynających nową pracę. Zespół widzi zadziałania w liczniku `budget_exceeded_total` i w logu z `tenantId`.

## Key Decisions Made

| Decyzja | Wybór | Dlaczego |
| --- | --- | --- |
| Co dostaje pracownik po budżecie biegu | Odpowiedź 200 / SSE `final` ze stałym tekstem, `needsHuman: true`, ostrzeżenia `NO_STRUCTURED_RESPONSE` i `RUN_TOKEN_BUDGET` | Zgodne z 11.11 i ze wzorcem limitu narzędzia; klient nie obsługuje nowego błędu. Roadmapa pisała „czytelnym błędem”. |
| Co liczy się do budżetu biegu | Tylko odpowiedzi modelu agenta (głównego i zapasowego) w bieżącej turze, razem z częścią po decyzji o zatwierdzeniu; `input_tokens + output_tokens` każdej z nich | Suma z wiadomości wątku, bez licznika w checkpoincie. Tokeny multi-query nie wchodzą. |
| Długa rozmowa | Suma zostaje bez zmian; gdy już pierwsze wywołanie tury przekracza budżet, osobny tekst o zbyt długiej rozmowie i powód `thread` w logu | Długa historia to prawdziwy koszt każdego wywołania; podsumowywanie historii to osobny wycinek (przegląd planu, F1). |
| Tekst po zatwierdzonym zwrocie | Gdy budżet zatrzyma turę po wykonanym zwrocie, odpowiedź mówi, że zwrot wykonano | Pracownik nie zleci zwrotu drugi raz (przegląd planu, F2). |
| Hook middleware | `wrapModelCall`, które zwraca oznaczoną wiadomość AI, zamiast `beforeModel` + `afterModel` + `jumpTo` z 11.11 | Nie dodaje kroku `recursionLimit` (pomiar: 6 kroków wobec 9) i nie zostawia licznika, który blokowałby kolejny bieg. |
| Znacznik wiadomości budżetu | `additional_kwargs.lc_source = "run_token_budget"` | Agent nadpisuje `name` wiadomości nazwą agenta (próba). |
| Gdzie powstaje zapis zużycia | W `RunUsageCollector`, jeden zapis na wywołanie modelu | Jedno miejsce liczenia zużycia (ustalenie 98), bez drugiego handlera. |
| Które biegi zapisują do `usage_daily` | 4 ścieżki API: chat, rozmowa, decyzja, triage. Evale i Studio nie. | Budżet dotyczy żądań HTTP; koszt evali zostaje w LangSmith. Odstępstwo od 11.11. |
| Które trasy blokuje budżet tenanta | `POST /v1/chat`, `POST …/messages`, `POST …/triage`. Decyzje przechodzą. | Zwrot zaczęty przed limitem da się dokończyć przed upływem TTL. Odstępstwo od 11.11. |
| Sygnał dla zespołu | Licznik `budget_exceeded_total{scope="run"\|"tenant_day"}` i log `warn` z `tenantId` | S-24 dostaje gotową metrykę; metryki budżetów odłożono tu z S-22. |
| Dzień, progi, kod odmowy | Dzień UTC; `RUN_TOKEN_BUDGET=60000`; `TENANT_DAILY_TOKEN_BUDGET=0` (wyłączony); 429 `BUDGET_EXCEEDED`; limit miękki | Ustalone w 11.11 i T16, bez zmian. |

## Scope

**In scope:**

- middleware `RunTokenBudget` w stosie obu agentów rdzenia, tekst i ostrzeżenie w finalizacji odpowiedzi;
- port `UsageLedger`, adaptery Postgres i w pamięci, migracja `007_usage_daily`;
- zapis zużycia z `RunUsageCollector` w 4 ścieżkach API;
- kod `BUDGET_EXCEEDED`, `Retry-After` w filtrze, `TenantBudgetGuard` na 3 trasach;
- zdarzenie metryki `budget_exceeded` i licznik Prometheus;
- zmienne `RUN_TOKEN_BUDGET` i `TENANT_DAILY_TOKEN_BUDGET`;
- README, `.env.example`, etap 5 i 11, ustalenia, model zagrożeń, T16, `evals/README.md`.

**Out of scope:**

- błąd zamiast odpowiedzi po budżecie biegu;
- tokeny multi-query w budżecie biegu, budżet biegu dla triage;
- przycinanie i podsumowywanie historii rozmowy;
- tokeny nieudanych prób modelu i odpowiedzi bez `usage_metadata`;
- blokada decyzji, twardy limit dzienny, budżety na tenanta lub użytkownika, budżet w dolarach;
- zapis zużycia evali i Studio;
- endpoint z bieżącym zużyciem, czyszczenie `usage_daily`;
- `docs/RUNBOOK.md`, dashboard i alerty (zadanie 11.20, S-24).

## Architecture / Approach

Budżet biegu to middleware `wrapModelCall` ustawione przed modelem zapasowym, obwodem i ponawianiem. Przed każdym wywołaniem modelu sumuje `input_tokens + output_tokens` z `usage_metadata` wiadomości AI po ostatniej wiadomości pracownika. Po przekroczeniu nie woła modelu, tylko zwraca oznaczoną wiadomość AI, a bieg kończy się zwykłą drogą; `finalizeSupportAnswer` rozpoznaje znacznik. Rdzeń podłącza metrykę i log przez wywołanie zwrotne, jak przy `onToolError`.

Licznik dzienny to port `UsageLedger` (`add`, `get`) z tabelą `usage_daily (tenant_id, day, tokens)`. `RunUsageCollector` dostaje licznik, zegar i tenanta i po każdym wywołaniu modelu robi jeden `INSERT … ON CONFLICT`. `TenantBudgetGuard` stoi po `RateLimitGuard`, czyta licznik dla dnia UTC i rzuca `BUDGET_EXCEEDED` przed uruchomieniem modelu i przed otwarciem strumienia SSE.

## Phases at a Glance

| Faza | Co dostarcza | Główne ryzyko |
| --- | --- | --- |
| 1. Budżet biegu | Tura zatrzymana po `RUN_TOKEN_BUDGET` kończy się jednym z trzech stałych tekstów i `needsHuman: true`; metryka i log | Miejsce w stosie: zatrzymanie nie może być ponawiane ani liczone przez obwód |
| 2. Dzienne zużycie tenanta | Tokeny każdego wywołania modelu z API trafiają do `usage_daily` | Nowe wymagane zależności kolektora dotykają 8 plików testów |
| 3. Odmowa po przekroczeniu | 429 `BUDGET_EXCEEDED` z `Retry-After` na 3 trasach; decyzje przechodzą | Wspólna aplikacja testowa przenosi licznik między testami |
| 4. Dokumenty i sprawdzenia ręczne | Dokumenty zgodne z kodem; wynik sprawdzeń z prawdziwym modelem i Postgresem | Sprawdzenia wymagają klucza dostawcy i Dockera |

**Prerequisites:** S-04, S-09, S-10 i S-22 są zamknięte. Docker dla `npm run test:integration`. Klucz dostawcy modelu dla sprawdzeń ręcznych.
**Estimated effort:** jeden przebieg `/goal` przez 4 fazy, potem sprawdzenia ręczne i przegląd implementacji.

## Open Risks & Assumptions

- Próg 60 000 pochodzi z T16, nie z pomiaru. Budżet biegu liczy tylko odpowiedzi agenta, więc próg po 2 tygodniach trzeba liczyć z biegów LLM agenta, a nie z całego śladu.
- Limit dzienny jest miękki: bieg w toku, żądania równoległe i decyzje mogą przekroczyć próg.
- Stos nie przycina historii, więc budżet biegu jest zarazem górną granicą długości rozmowy. Po jej przekroczeniu tury z narzędziami w tej rozmowie nie wracają do działania, a każda próba kosztuje jedno wywołanie modelu. Pomiar bez bazy wiedzy: ok. 110 tur; z kontekstem bazy wiedzy szacunek to 10–30 tur.
- W nowej rozmowie 8 wywołań z limitu wywołań to ok. 50 tys. tokenów, więc przy 60 000 budżet biegu rzadko zadziała przed tym limitem.
- Gdy budżet biegu wyczerpie się przed decyzją o zatwierdzeniu, zwrot po zatwierdzeniu się wykona, a odpowiedzią będzie tekst o wykonanym zwrocie z `needsHuman: true`.
- Zapis do licznika jest w ścieżce wywołania modelu. Zawieszona baza wydłuża każde wywołanie o 5–15 s; błąd zapisu kończy się ostrzeżeniem w logu, a zużycie tego wywołania nie trafia do licznika.
- Nieudane próby modelu i odpowiedzi bez `usage_metadata` nie wchodzą do żadnej sumy.
- Budżet biegu działa też w evalach i w Studio, bo powstaje w `createCore`.
- Z `PERSISTENCE=memory` licznik dzienny jest na proces i znika po restarcie.

## Success Criteria (Summary)

- Pracownik, którego sprawa zużyła budżet biegu, dostaje jasną informację o przekazaniu konsultantowi, a kolejna wiadomość w rozmowie działa.
- Tenant po przekroczeniu dziennego budżetu dostaje 429 z czasem do ponowienia na nowej pracy, a czekające decyzje nadal da się podjąć.
- Zespół odczytuje dzienne zużycie tenanta z `usage_daily` i widzi zadziałania budżetów w `/metrics` i w logach.
