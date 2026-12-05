# Ocena planu alternatywnego i propozycje zmian

Data: 2026-12-04.

Ocena `docs/PLAN-ALTERNATYWNY.md` według reguł z banku `mz-agent-idea-bank` (pamięć i stan, HITL i narzędzia, architektura, bezpieczeństwo, RAG, ewaluacja, obserwowalność, koszty i wdrożenie). Materiał: tekst planu alternatywnego, nagłówki i wyszukiwanie słów w `docs/PLAN-IMPLEMENTACJI.md` oraz obecny kod (`src/models/`, `src/config/env.ts`, `package.json`). Zadań głównego planu nie czytano w całości. Gdzie werdykt zależy od ich treści, wpisano `UNKNOWN`.

Ten plik zawiera propozycje. Plan alternatywny nie został jeszcze zmieniony.

## Werdykt

Plan nadaje się do nauki w kolejności „najpierw działa, potem lepiej”. Ma dwa błędy, które prowadzą do utraty danych i działań bez zgody.

1. **Kolejność etapów.** Zwrot z zatwierdzeniem przez człowieka wchodzi w etapie 8. Uwierzytelnianie, limity, PII i śledzenie przychodzą w etapie 10. Ochrona przed poleceniami ukrytymi w dokumentach przychodzi w etapie 15, a RAG działa obok narzędzia zwrotu od etapu 8. Przez kilka etapów agent może zwracać pieniądze bez tożsamości zatwierdzającego, bez śladu i bez limitów.
2. **Pominięte zadania głównego planu.** Plan nie wymienia zadań 4.3 (lease wątku i idempotencja), 10.2 (trwały audyt), 10.3 (uprawnienia do rozmów i zwrotów), 10.5–10.8 i 8.3 (bramka CI z evalami) ani w etapach, ani w sekcji „Dalej”. Zadania 11.1, 11.24, 11.25 i 11.26 są odłożone, a to one domykają bezpieczeństwo zwrotów.

## Propozycje zmian w planie alternatywnym

Kolejność według wagi: najpierw wyciek danych i działania bez uprawnień, potem podwójne skutki, potem wdrożenie, koszty i pomiar.

| # | Reguły | Zmiana | Gdzie | Nakład |
|---|---|---|---|---|
| 1 | HN-21, HN-52, HN-53 | Przenieść uwierzytelnianie kluczem API i tożsamość (7.2) oraz uprawnienia do rozmów i zwrotów (10.3) do etapu 5, przed pierwszy endpoint rozmowy. Etap 8 nie może działać bez tożsamości zatwierdzającego. | etapy 5, 8, 10 | S |
| 2 | MS-32, HN-25, SE-21 | Dodać trwały audyt (10.2) do etapu 8. Każda decyzja o zwrocie trafia do tabeli tylko do dopisywania. | etap 8 | S |
| 3 | SE-4, SE-6, SE-9, SE-11, MS-9 | Owijanie fragmentów bazy wiedzy jako danych z 11.8 przenieść do etapu 7. W etapie 15 zostają canary i ochrona przed wyciekiem promptu. | etapy 7, 15 | M |
| 4 | MS-39, HN-49, HN-24 | Dodać do etapu 8 lease wątku i idempotencję (4.3, 7.3) oraz „zwrot już wykonany przy ponowieniu” i warunek zwrotu w chwili zapisu (11.25). Bez nich podwójne kliknięcie albo ponowienie wykonuje zwrot drugi raz. | etap 8 | M |
| 5 | MS-42, MS-44, MS-45 | Retencję i usuwanie rozmów (11.17) oraz decyzję o szyfrowaniu checkpointów (szyfrowanie dysku albo bazy) przenieść do etapu 6, razem z Postgresem. | etapy 6, 18 | M |
| 6 | MS-52, MS-54, HN-28, HN-27 | Dodać do etapu 8 zgodność czekających zatwierdzeń i ścieżkę odrzuconego zwrotu (11.24) oraz zerowanie liczników biegu (11.1). | etap 8 | S |
| 7 | SE-24, SE-26, SE-28 | W etapie 5 dodać bufor strumienia SSE, który przed wysłaniem usuwa obrazy, obce linki i PII. Strażniki w `afterModel` nie widzą tokenów strumienia. | etap 5 | M |
| 8 | OB-1, OB-2, OB-8 | LangSmith z anonimizacją (1.2) i `requestId` w biegach (10.7) przenieść do etapu 3. Zmienna `LANGSMITH_TRACING` już jest w `env.ts`. | etapy 3, 10 | S |
| 9 | KW-8, KW-15, KW-28, KW-23 | Dopisać do etapu 2: `maxTokens` i `timeout` dla każdej roli modelu, datowane snapshoty modeli w przykładach zamiast aliasów oraz `overrides` dla `@langchain/core` w `package.json`. | etap 2 | S |
| 10 | EV-26, EV-28, EV-29 | Dodać do etapu 12 bramkę CI z evalami (8.3) i przypadki złośliwe oraz spoza bazy (10.8), z asercją „zero wywołań `request_refund`”. Bez testów to jedyna automatyczna ochrona przed regresją. | etap 12 | M |

### Do decyzji

Reguły testowe (MS-19, MS-51, EV-16, EV-19, EV-20, KW-21) mają werdykt `FAIL` z powodu decyzji „bez testów” (kamień M-1). Propozycja: jeden wyjątek przed etapem 8, dopisany jako nowy punkt `T<n>` w `docs/TO-BE-DISCUSSED.md`. Test sprawdza, że podwójne wznowienie tego samego zatwierdzenia wykonuje zwrot dokładnie raz. Ręczne sprawdzenie przez `curl` nie wykryje wyścigu dwóch wznowień.

## Pozostałe uwagi bez osobnej poprawki

- **RG-18:** `RETRIEVAL_MIN_SCORE` = 0.3 (`src/config/env.ts:71`) to stała bez kalibracji na oznaczonym zbiorze pytań.
- **RG-19:** wersja indeksu wchodzi w etapie 13, a zmianę modelu embeddingów plan opisuje już w etapie 2.
- **KW-18:** model zapasowy jest „opcjonalny” i nie ma filtra błędów (401, 403 i `insufficient_quota` mają alarmować, a nie przełączać model).
- **KW-9:** etap 2 nie sprawdza drugiego dostawcy, więc zmiana modelu nie przechodzi przez evale.
- **KW-13:** budżet z 11.11 liczy tokeny, a reguła wymaga budżetu w dolarach z marginesem przed wywołaniem.
- **HN-47, MS-56, MS-59:** limity wywołań, przycinanie i podsumowanie historii wchodzą w etapie 10, a agent z narzędziami i pamięć działają od etapów 4 i 6.
- **MS-64:** przycinanie historii używa `countTokensApproximately` bez marginesu (główny plan, l. 1176).
- **AR-37, HN-48, MS-31, MS-43:** brak wykrywania powtórzonych wywołań, bezpiecznika narzędzia, wznawiania martwych biegów i terminu dla czekającego zatwierdzenia.
- **SE-2:** brak modelu zagrożeń w repozytorium.

## Załącznik: werdykty dla reguł

| Reguły | Werdykt | Dowód | Uwaga |
|---|---|---|---|
| HN-21, HN-53, HN-52 | FAIL | etap 8 przed etapem 10 (7.2), zadania 10.3 nie ma w planie | zatwierdza każdy, kto zna `conversationId` |
| MS-32, HN-25, SE-21 | FAIL | zadania 10.2 nie ma w planie | decyzje tylko w checkpoincie |
| MS-39, HN-49, HN-24, MS-40 | FAIL | 4.3 pominięte, 7.3 w etapie 10, 11.25 w „Dalej” | podwójny zwrot |
| HN-28, HN-27, HN-10, HN-15, HN-17 | FAIL | 11.24 i 11.26 w „Dalej”, 11.1 pominięte | |
| MS-43 | FAIL | brak terminu dla `interrupt()` | |
| MS-42, MS-44 | FAIL | 11.17 w etapie 18, checkpointy od etapu 6 | |
| MS-45, SE-37 | FAIL | brak decyzji o szyfrowaniu | |
| SE-4, SE-6, SE-9, SE-11, MS-9 | FAIL | 11.8 w etapie 15, RAG i zwrot wcześniej | |
| SE-2 | FAIL | brak modelu zagrożeń | |
| SE-24, SE-26 | FAIL | SSE w etapie 5 bez strażnika w strumieniu | |
| SE-28 | FAIL | PII w etapie 10, checkpoint od etapu 6 | |
| SE-12 | FAIL | strażniki w etapie 10, endpointy od etapu 3 | |
| SE-18, SE-19, SE-27 | FAIL | brak stałych odpowiedzi, kalibracji detektorów, sprawdzania twierdzeń | |
| SE-22 | UNKNOWN | 10.4 i 11.11 | czy licznik 10.4 jest we wspólnym magazynie |
| SE-13, SE-14, SE-25, SE-29, SE-7 | UNKNOWN | 5.3, 11.8, 1.2, 11.13 | |
| SE-16, SE-30, SE-39 | N/A | brak równoległych kontroli, pseudonimizacji, uploadu | |
| HN-3, HN-4, HN-11, HN-18, HN-20, HN-19 | PASS | 5.3 i ADR 0004 (`per_call`), 7.5 (`INVALID_DECISION`) | |
| HN-23 | N/A | `per_call` wykonuje wywołanie w tym samym przerwaniu | |
| HN-7 | FAIL | jedna rola `refund:approve` | do decyzji |
| HN-47 | FAIL | limity w etapie 10, narzędzia od etapu 4 | |
| HN-41 | FAIL | brak `toolErrorMiddleware` w planie | |
| HN-38, RG-38 | FAIL | 10.6 pominięte | |
| HN-46 | FAIL | `statement_timeout` (11.27) w „Dalej” | |
| HN-48 | FAIL | brak licznika kolejnych błędów narzędzia | |
| HN-5, HN-8, HN-14, HN-29–HN-32, HN-36, HN-37, HN-39, HN-42–HN-44, HN-63, HN-64, HN-66 | UNKNOWN | 5.2–5.4, 11.15 | |
| HN-65 | PASS | 11.15, lista dozwolonych narzędzi MCP | |
| HN-33, HN-40, HN-55, HN-57–HN-59, HN-62 | N/A | brak narzędzi kod/SQL/plik/URL i zależnych zapisów | |
| MS-27, MS-28, MS-29, AR-12, AR-11, AR-14, AR-8, MS-11 | PASS | Postgres w etapie 6, `createCore` (ADR 0002), `setup()` w skrypcie migracji | |
| MS-52, MS-54 | FAIL | brak `schemaVersion`, 11.24 w „Dalej” | |
| MS-31 | FAIL | brak wznawiania martwych biegów | |
| MS-21, MS-22 | FAIL | brak `durability` i metryk checkpointów | |
| MS-56, MS-59 | FAIL | etap 10, pamięć od etapu 6 | |
| MS-64 | FAIL | `countTokensApproximately` bez marginesu | |
| MS-63 | FAIL | budżet kontekstu z 11.12 nie wchodzi | |
| MS-60, MS-61, MS-19, MS-49, MS-51 | FAIL | decyzja M-1 | |
| MS-4, MS-5, MS-20, MS-75 | UNKNOWN | 6.1, 10.7, 11.13 | |
| MS-8, MS-15, MS-16, MS-18, MS-70, MS-71 | N/A | brak pętli, równoległości, pamięci długoterminowej | |
| AR-37 | FAIL | brak wykrywania powtórzeń | |
| AR-47 | FAIL | zwrot zapisuje ticket i audyt, 11.25 odłożone | |
| AR-15, AR-16, AR-22–AR-24, AR-26–AR-30, AR-13, AR-43, AR-45, AR-46 | UNKNOWN | 6.1, 11.13 | |
| AR-9, AR-10, AR-17, AR-18, AR-25, AR-32, AR-33, AR-35, AR-40, AR-48, AR-51 | N/A | brak tych mechanizmów | AR-10 sprawdzić przy 5.1 |
| RG-16, RG-9, RG-10 | PASS | 4.2 (HNSW), 3.2 (deduplikacja) | |
| RG-18 | FAIL | `src/config/env.ts:71` | |
| RG-19 | FAIL | wersja indeksu w etapie 13 | |
| RG-1 | FAIL | ingest z CLI bez statusu i stanu `failed` | niska waga |
| RG-3–RG-6, RG-8, RG-20, RG-22, RG-24, RG-27–RG-29, RG-37 | UNKNOWN | 3.1, 4.2, 11.6, 11.7, 11.9 | |
| OB-1 | FAIL | LangSmith w etapie 10 | |
| OB-2, OB-3, OB-8 | FAIL | 10.7 pominięte, 11.5 w etapie 13 | |
| OB-11 | FAIL | brak licznika brakującego `usage_metadata` | |
| OB-4, OB-7, OB-10, OB-12, OB-13, OB-16, OB-21, OB-25, OB-30, OB-31 | FAIL | żaden etap tego nie ma | |
| OB-28 | FAIL | brak retencji śladów | |
| OB-9, OB-29 | PASS | 11.16, 11.20 (etap 17) | późno |
| OB-5, OB-6, OB-17–OB-20, OB-22–OB-24, OB-26 | UNKNOWN | 11.3, 11.20 | |
| OB-14 | N/A | brak cache | |
| EV-26 | FAIL | 8.3 pominięte | |
| EV-28, EV-29, EV-9 | FAIL | 10.8 pominięte | |
| EV-22, EV-23 | FAIL | 11.23 w „Dalej” | |
| EV-7, EV-10 | FAIL | brak oceny klasyfikacji triage | |
| EV-14, EV-15 | FAIL | 11.27 w „Dalej”, brak kalibracji sędziego | |
| EV-21 | FAIL | 11.19 w „Dalej” | |
| EV-25 | FAIL | etap 12 mierzy tylko jakość | |
| EV-16, EV-19, EV-20, KW-21 | FAIL | decyzja M-1 | |
| EV-33 | FAIL | subagent bez oceny przekazania | |
| EV-2–EV-6, EV-11, EV-13, EV-27, EV-30, EV-32 | UNKNOWN | 8.1, 8.2, 11.16 | |
| EV-34 | N/A | brak pamięci długoterminowej | |
| KW-8 | FAIL | `src/models/create-chat-model.ts:6`, brak `maxTokens` | |
| KW-15 | FAIL | jeden `MODEL_TIMEOUT_MS`, OpenRouter bez timeoutu | |
| KW-28 | FAIL | aliasy bez daty w przykładach | |
| KW-23 | FAIL | brak `overrides` dla `@langchain/core` | |
| KW-18 | FAIL | model zapasowy opcjonalny, bez filtra błędów | |
| KW-9 | FAIL | zmiana modelu bez evali | |
| KW-13 | FAIL | budżet w tokenach, nie w dolarach | |
| KW-30 | FAIL | brak budżetu tenant/feature w warstwie modelu | |
| KW-11 | FAIL | brak `anthropicPromptCachingMiddleware` | |
| KW-1, KW-7, KW-17 | FAIL | brak kalkulacji kosztu, ustawienia reasoning, Batch API | niska waga |
| KW-14, KW-22, KW-29 | FAIL | brak RTO/RPO i manifestu wydania | |
| KW-16 | PASS | etap 5, `res.on("close")` i `signal` | |
| KW-2, KW-10, KW-20 | UNKNOWN | 11.10, 11.11 | czy stan breakera jest wspólny |
| KW-6 | N/A | brak kaskady modeli | |
