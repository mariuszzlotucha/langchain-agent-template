# Grafy agenta i triage w LangGraph Studio — Plan Brief

> Full plan: `context/changes/langgraph-studio/plan.md`

## What & Why

Zespół ma otwierać graf agenta rozmowy i graf triage w LangGraph Studio i przechodzić bieg krok po kroku, razem z przerwaniem na zatwierdzenie zwrotu i na eskalację. Dziś `langgraph.json` ma pustą listę `graphs`, więc `npm run langgraph:dev` nie pokazuje nic. To zadanie 9.1 i wycinek S-27 roadmapy (MS-18).

## Starting Point

`createCore` w `src/composition.ts` zawsze tworzy własny checkpointer i store, a rdzeń ma dwa agenty: bezstanowy (`/v1/chat`) i rozmowy (ze zwrotami). Pliku `src/studio.ts` nie ma. Biegi w API dostają kontekst, tracer z anonimizatorem i limit rekurencji z konfiguracji biegu; bieg uruchomiony przez serwer Studio nie dostaje żadnej z tych rzeczy.

## Desired End State

`npm run langgraph:dev` startuje serwer na `localhost:2024` z grafami `support_agent` (agent rozmowy) i `ticket_triage`. Bieg agenta działa bez wpisywania kontekstu, na tenancie z `SEED_TENANT_ID` i bez uprawnień do zwrotów. Ślady biegów ze Studio idą do LangSmith przez ten sam anonimizator co ślady z API.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
| --- | --- | --- |
| Który agent jest `support_agent` | Agent rozmowy, z `request_refund` i przerwaniem | Studio ma pokazywać ścieżkę produkcyjną z zatwierdzeniem, a platforma daje checkpointer. |
| Kontekst biegu w Studio | Domyślny: `SEED_TENANT_ID`, stały `userIdHash`, świeży `requestId`, `roles: []`; kontekst biegu wygrywa, a całość przechodzi `ToolContextSchema.parse` | Bez kontekstu bieg pada na `ZodError`, a zasada 12 README mówi, że Studio nie ma uprawnień. |
| Ślady do LangSmith | Tracer rdzenia przypięty do grafów, obcy `LangChainTracer` usuwany z biegu | Jedna reguła PII dla API i Studio. |
| Testy | Jednostkowe w Vitest; serwer dev sprawdzany ręcznie | Szybka bramka bez portów i procesu CLI w CI. |
| Persystencja rozmów | `platformManagedPersistence`: rdzeń bez checkpointera i store | Serwer i tak podmienia oba, a własne otwierałyby zbędną pulę. |
| Dane domenowe | Według `.env` (domyślnie Postgres) | Baza wiedzy w pamięci jest pusta, więc triage zawsze by eskalował. |
| Mechanizm kontekstu | Nadpisanie `stream` na grafie po `withConfig` | Próba: `withConfig({ context })` przegrywa z `context: {}` serwera, a `stream` obejmuje `invoke` i `streamEvents` `v2`/`v3`. |
| Limit rekurencji i etykiety | `RECURSION_LIMIT`, `runName`, tagi i wersje przypięte przez `withConfig`; test porównuje etykiety z builderami API | Serwer nie podaje limitu (zostaje 25), a zasada 6 README wymaga etykiet w każdym biegu. |

## Scope

**In scope:**
- Opcja `platformManagedPersistence` w `createCore`; opcjonalny checkpointer w grafie triage.
- `src/studio/studio-graphs.ts`, `src/studio.ts`, wpisy w `langgraph.json`, skrypt `langgraph:dev` z `--no-browser`.
- Testy jednostkowe kompozycji i Studio.
- README (sekcja Studio i nieaktualne zdania), `ustalenia.md`, opis zadania 9.1, mapa plików, wpis w `docs/THREAT-MODEL.md`.

**Out of scope:**
- Agent bezstanowy jako osobny graf; domyślna rola `support:agent`.
- Test z prawdziwym serwerem dev w CI; schemat kontekstu w Studio.
- Zabezpieczenia API w Studio (uwierzytelnianie, limity, lease, TTL zatwierdzeń).
- Wdrożenie na LangGraph Platform, obraz Dockera (S-26), pełna przebudowa README (S-28).

## Architecture / Approach

`langgraph.json` wskazuje `src/studio.ts`. Ten plik czyta env, woła `createCore(env, { platformManagedPersistence: true })` i eksportuje wynik `createStudioGraphs(core)`. `createStudioGraphs` bierze `core.conversationAgent.graph` i `core.triageGraph`, przypina im przez `withConfig` tracer rdzenia, limit rekurencji i etykiety, a potem nadpisuje `stream`, żeby przy każdym biegu usunąć obcy tracer i, dla agenta, scalić kontekst domyślny z kontekstem biegu. Serwer dev dokłada własny checkpointer i store. Nic w tej ścieżce nie importuje Nest.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Rdzeń bez własnej persystencji | `createCore` z `platformManagedPersistence`, agent rozmowy i triage bez checkpointera | `checkpointer` i `store` stają się `null` w typie; atrapa w teście kompozycji rozpoznaje agenta po checkpointerze. |
| 2. Wejście Studio i dokumentacja | Dwa grafy w Studio, kontekst domyślny, ślady z anonimizacją, README | Nadpisanie `stream` opiera się na zachowaniu LangGraph 1.7.7; zmiana wersji może je zepsuć, pilnuje tego test. |

**Prerequisites:** S-07 (graf triage) zrobione; Docker dla `npm run test:integration`; klucz modelu w `.env` do sprawdzeń ręcznych.
**Estimated effort:** 1 sesja implementacji w 2 fazach i sprawdzenia ręczne.

## Open Risks & Assumptions

- Hostowane Studio może wymagać logowania do LangSmith w przeglądarce; wtedy krok 2.11 potrzebuje użytkownika. Przejście krok po kroku sprawdza też 2.13 przez API serwera.
- Kontekst biegu bez parsowania wyłączałby zatwierdzenie zwrotu (`interruptOn` czytane przez middleware); plan wymaga `ToolContextSchema.parse` i testu.
- Nie wiadomo, czy interfejs Studio pozwala wpisać kontekst biegu bez schematu; role da się podać przez kontekst asystenta albo API serwera.
- Zatwierdzenie zwrotu w Studio omija TTL i audyt decyzji z API. Zwrot nadal wymaga roli i mieści się w limitach przepływu zwrotów.
- Zmiana wersji `@langchain/langgraph` albo `@langchain/langgraph-cli` może zmienić ścieżkę wywołania grafu; testy `v2` i `v3` to wykryją.

## Success Criteria (Summary)

- `npm run langgraph:dev` i `/assistants/search` pokazują `support_agent` i `ticket_triage`.
- Bieg agenta bez kontekstu odpowiada na pytanie o ticket, a zwrot bez roli jest odrzucany.
- Ślad biegu ze Studio ma zamaskowany adres e-mail.
