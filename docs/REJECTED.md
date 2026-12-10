# Odrzucone

Data: 2026-11-27.

Ten dokument wymienia pozycje, których plan implementacji celowo nie zawiera. Każda pozycja ma powód i warunek, przy którym warto do niej wrócić.

Źródła pozycji:
- `docs/archive/DO-ZROBIENIA-WZGLĘDEM-OGŁOSZENIA-AI-ENGINEER.md`;
- wcześniejsze przeglądy w `docs/`, głównie `archive/OCENA-I-DOBRE-PRAKTYKI.md` i `archive/OCENA-LANGCHAIN-NAUKA.md`.
- ponowny przegląd z 2026-12-03 wszystkich analiz w `docs/` i `docs/archive/` (sekcja 10);
- OWASP Top 10 for LLM Applications 2025 (sekcja 12).

Pozycje, które wymagają decyzji, a nie odrzucenia, są w `docs/TO-BE-DISCUSSED.md`.

---

## 1. Decyzje

| # | Pozycja | Dlaczego nie | Kiedy wrócić |
|---|---|---|---|
| R1 | Serwis w Pythonie (FastAPI, pytest) | Decyzja z 2026-11-26: szablon zostaje w TypeScript. Wzorce z planu przenoszą się na Pythona, ale drugi język podwaja narzędzia, CI i zależności. | Gdy zespół docelowy pracuje w Pythonie albo potrzebna biblioteka istnieje tylko w ekosystemie Pythona. |

## 2. Z ogłoszeń o pracę

| # | Pozycja | Dlaczego nie | Kiedy wrócić |
|---|---|---|---|
| R2 | Fine-tuning (LoRA, pełny) | Nie ma danych treningowych ani problemu, którego nie rozwiązuje prompt z RAG. Fine-tuning wymaga oznaczonego datasetu, evali przed i po, wersjonowania modelu i zasad etyki danych. | Gdy eval pokaże powtarzalny błąd, którego nie naprawia zmiana promptu ani retrievalu, i będzie co najmniej kilkaset oznaczonych przykładów. |
| R3 | Druga baza wektorowa (Qdrant, Pinecone) | Port `VectorIndex` już pozwala na zamianę. pgvector z HNSW wystarcza dla bazy wiedzy tej skali. Druga baza to druga usługa do utrzymania i do kopii zapasowych. | Gdy pomiar pokaże, że liczba fragmentów albo opóźnienie wyszukiwania przekracza możliwości pgvector. |
| R4 | Cache odpowiedzi modelu | Odpowiedź zależy od historii rozmowy, tenanta, wersji promptu i wersji indeksu. Błędny klucz pokazałby odpowiedź innemu użytkownikowi. Pytania w rozmowach rzadko się powtarzają. | Gdy pojawią się pytania bez kontekstu rozmowy, np. publiczne FAQ, a pomiar pokaże dużo powtórzeń. |
| R5 | Cache embeddingów zapytań | Ingestion już osadza tylko nowe fragmenty (zadanie 3.2). Zapytania i ich warianty z multi-query rzadko są identyczne. | Gdy pomiar pokaże, że ponad 20% zapytań się powtarza. |
| R6 | Sprawdzanie ugruntowania przez LLM w każdym żądaniu | Podwaja koszt i wydłuża odpowiedź. Plan ma walidację cytowań, `needsHuman` przy braku kontekstu i groundedness w evalach. | Gdy ocena online (`TO-BE-DISCUSSED.md`, T8) pokaże groundedness poniżej progu mimo walidacji cytowań. |
| R7 | Własny frontend dashboardu | Grafana z zadania 11.20 pokazuje te same dane bez nowego kodu. | Gdy z dashboardu mają korzystać osoby bez dostępu do Grafany, np. PM w panelu produktu. |

## 3. Z repozytorium `Hendrixer/agents-v2`

| # | Pozycja | Dlaczego nie | Kiedy wrócić |
|---|---|---|---|
| R8 | Procent okna kontekstu modelu jako wskaźnik | `gpt-4.1-mini` ma okno ponad miliona tokenów (ustalenie 38 w planie), więc procent jest bliski zera i nic nie mówi o koszcie. Zadanie 11.12 pokazuje zużycie względem budżetu `trimMaxTokens`. | Gdy model ma małe okno i limit okna jest bliżej niż budżet. |
| R9 | Ręcznie napisana pętla agenta | `createAgent` z middleware daje checkpointer, HITL, limity i ponawianie. | — |
| R10 | Szacowanie tokenów przez liczbę znaków jako miara zużycia | Plan liczy tokeny z `usage_metadata` od dostawcy. Szacunek zostaje tylko w budżecie kontekstu RAG (zadanie 11.12), gdzie dokładność nie jest potrzebna. | — |
| R11 | Sędzia LLM ze skalą 1–10 bez rubryki | Skala bez kryteriów daje niestabilne oceny. Plan ma ocenę tak/nie z uzasadnieniem. | Gdy potrzebna będzie ocena stylu odpowiedzi. Wtedy z rubryką i przykładami. |
| R12 | Narzędzie powłoki bez sandboxa | Agent obsługi nie potrzebuje powłoki. | — |
| R13 | Stała odpowiedź „I apologize…” przy błędzie strumienia | Ukrywa błąd przed klientem i przed metrykami. Plan wysyła zdarzenie `error` z kodem (Review Focus 4). | — |

## 4. Techniki RAG i agentów z wcześniejszych przeglądów

Numery punktów odnoszą się do `docs/archive/OCENA-I-DOBRE-PRAKTYKI.md`, sekcja 7.1, chyba że podano inaczej.

| # | Pozycja | Dlaczego nie | Kiedy wrócić |
|---|---|---|---|
| R14 | HyDE (p. 3) | Dodatkowe wywołanie modelu przed każdym wyszukiwaniem. Multi-query i hybryda z zadania 11.6 już poprawiają kompletność wyników. | Gdy eval pokaże pytania, których nie znajduje ani wyszukiwanie wektorowe, ani leksykalne. |
| R15 | Self-query retriever (p. 5) | Baza wiedzy nie ma metadanych, po których warto filtrować na podstawie pytania. | Gdy dokumenty dostaną metadane, np. produkt, kraj albo datę obowiązywania. |
| R16 | Multi-vector i parent-document retriever (p. 2) | Fragmenty z nagłówkami (zadanie 11.7) dają kontekst sekcji. Podsumowania fragmentów kosztują przy każdym ingestion. | Gdy fragmenty okażą się za krótkie do odpowiedzi, a dłuższe obniżą trafność. |
| R17 | Router semantyczny (p. 4) i `modelRouterMiddleware` (sekcja 10) | Jeden agent i jeden model główny. Router modeli to dodatkowe wywołanie klasyfikatora na bieg, a API jest w becie. | Gdy koszt na turę przekroczy budżet, a eval pokaże, że tańszy model wystarcza dla części pytań. |
| R18 | Corrective RAG z wyszukiwaniem w sieci (p. 26) | Agent ma odpowiadać tylko z bazy wiedzy firmy. Wyszukiwanie w sieci to nowe źródło niezaufanych danych. | — |
| R19 | Text-to-SQL (p. 6) | Dane domeny są za portami z typowanymi metodami. | Gdy potrzebne będą analizy ad hoc na danych tenanta. Wtedy tylko odczyt i lista dozwolonych tabel. |
| R20 | Pętla refleksji (p. 12) | Dodatkowe wywołania przy każdej odpowiedzi. Walidacja cytowań i evale pilnują jakości taniej. | Gdy eval pokaże błędy, które poprawia druga runda. |
| R21 | `llmToolSelectorMiddleware` i wybór narzędzi przez embeddingi (p. 11) | Agent ma 5 narzędzi. | Gdy narzędzi będzie ponad 15, np. po podłączeniu kilku serwerów MCP. |
| R22 | `openAIModerationMiddleware` (sekcja 9) | Czat służy pracownikom obsługi (zadanie 10.3). Moderacja treści to inne zagrożenie niż prompt injection i wiąże szablon z jednym dostawcą. | Gdy czat zostanie udostępniony klientom końcowym. |
| R23 | Rejestr agentów z `GET /agents` (`archive/OCENA-LANGCHAIN-NAUKA.md`, sekcja 6, p. 1) | API ma jednego agenta rozmowy. | Gdy klient będzie wybierał spośród kilku agentów. |
| R24 | Supervisor i handoff między agentami | ADR 0007 wybiera subagenta jako narzędzie: mniej wspólnego stanu i prostsze testy. Handoff wymaga przekazania rozmowy i wspólnego stanu. | Gdy pojawi się drugi agent z własnymi narzędziami i własnym rodzajem spraw, np. agent rozliczeń. Wtedy dispatcher (przekazanie sprawy jednemu specjaliście), a nie supervisor ani swarm (R32): wiadomo, który agent prowadzi sprawę, więc HITL i audyt zostają proste. |

## 5. MCP

| # | Pozycja | Dlaczego nie | Kiedy wrócić |
|---|---|---|---|
| R25 | Klient MCP przez stdio | Konfiguracja ze zmiennych środowiskowych uruchamiałaby dowolne procesy na serwerze. Zadanie 11.15 łączy się tylko przez HTTP. | Gdy serwer MCP będzie częścią obrazu aplikacji, a komenda będzie wpisana w kod, nie w konfigurację. |
| R26 | Narzędzia MCP z efektem ubocznym | Wymagają HITL, idempotencji i audytu po stronie systemu zewnętrznego. Zadanie 11.15 ładuje tylko narzędzia z listy dozwolonych i zakłada, że tylko odczytują dane. | Gdy pojawi się konkretna akcja w systemie zewnętrznym. Wtedy narzędzie z `interruptOn` i kluczem idempotencji. |

## 6. Z repozytorium `Hendrixer/ai-engineering-fundamentals`

Przegląd z 2026-11-27. Przyjęte koncepcje są w zadaniu 11.23 i w punktach T8 i T17–T21 w `docs/TO-BE-DISCUSSED.md`. Rejestr narzędzi i sandbox do kodu repozytorium też odrzuca; u nas to R21 i R12.

| # | Pozycja | Dlaczego nie | Kiedy wrócić |
|---|---|---|---|
| R27 | Narzędzia wykonywane po stronie klienta (narzędzie bez `execute`, które pauzuje pętlę agenta do odpowiedzi przeglądarki) | Szablon nie ma frontendu, a stan potrzebny agentowi (tickety, zwroty, baza wiedzy) jest na serwerze. Pauzę pętli na decyzję człowieka już daje HITL z checkpointerem. | Gdy powstanie interfejs, w którym agent musi odczytać stan istniejący tylko u klienta, np. otwarty formularz albo zaznaczenie. |
| R28 | Narzędzia wsadowe do edycji wielu elementów w jednym wywołaniu | U nich to edycja kanwy. U nas jedyna akcja z efektem ubocznym to zwrot, a limit `refundRunLimit: 1` celowo pozwala na jeden zwrot na bieg. | Gdy pojawi się akcja na wielu obiektach bez efektu finansowego, np. zmiana statusu kilku ticketów. |
| R29 | Braintrust jako platforma evali | Plan używa LangSmith do trace'ów, datasetów, eksperymentów i feedbacku. Druga platforma to drugi dostawca danych i druga umowa powierzenia. | Gdy zespół docelowy używa już Braintrust. |
| R30 | Kompaktowanie historii według liczby znaków z podsumowaniem jako wiadomością systemową | Plan ma `summarizationMiddleware` z licznikiem tokenów i własnym promptem (zadanie 11.23). Podsumowanie jako wiadomość systemowa nadałoby tekstowi z wyników narzędzi rangę instrukcji systemu. | — |

## 7. Z repozytorium `sgoldfarb2-fem/practical-ai-agents-code-exercise`

Przegląd z 2026-11-27. Mapa wzorców jest w zadaniu 11.22 (`docs/WZORCE-AGENTOWE.md`), a evaluator-optimizer dla triage w `docs/TO-BE-DISCUSSED.md`, punkt T22.

| # | Pozycja | Dlaczego nie | Kiedy wrócić |
|---|---|---|---|
| R31 | Plan-and-execute (cały plan na początku, bez ponownego planowania, tańszy model jako wykonawca) | Sprawy obsługi to 2–3 wywołania narzędzi, więc plan niczego nie porządkuje. Plan bez ponownego planowania psuje się, gdy krok się nie uda, np. ticketu nie ma albo zwrot jest odrzucony. ReAct w `createAgent` reaguje na wynik każdego kroku. | Gdy pojawią się zadania z kilkunastoma krokami o przewidywalnej kolejności, np. obsługa reklamacji z kilkoma systemami. |
| R32 | Swarm, czyli agenci przekazujący sobie rozmowę w dowolnym kierunku | Nie ma jednego agenta odpowiedzialnego za sprawę, więc trudniej przypisać decyzję HITL, audyt i limity biegu. Wspólna historia wszystkich agentów rośnie z każdym przekazaniem. | — Przy drugim agencie dispatcher (R24). |
| R33 | Głosowanie, czyli kilka równoległych wywołań na to samo pytanie i wybór większości | Mnoży koszt każdego żądania. Dla guardrailu i klasyfikacji triage jedno wywołanie ze schematem i evalem wystarcza. | Gdy eval pokaże niestabilną klasyfikację, której nie poprawia prompt, a koszt błędu jest wysoki. |

## 8. Z repozytorium `Hendrixer/harness-engineering`

Przegląd z 2026-11-27. Domyślny komunikat odrzucenia, odpowiedź po zablokowanym wywołaniu i zgodność czekających zatwierdzeń są w zadaniu 11.24 (ustalenia 49 i 50). Czas życia czekającego zatwierdzenia jest w `docs/TO-BE-DISCUSSED.md`, punkt T23.

Koncepcje, które projekt już ma:
- checkpoint po każdym kroku i wznowienie po restarcie: `PostgresSaver` i test trwałości przerwania (zadanie 5.3);
- efekt uboczny dokładnie raz: `refundId` równy `toolCallId` i idempotentne `recordRefund` (zadania 2.2, 5.1 i 5.2);
- trwałe zatwierdzenie przez człowieka: HITL `per_call` i endpoint decyzji (zadania 5.3 i 7.5);
- kompaktowanie według tokenów: `summarizationMiddleware` z `trigger: { tokens }` i własnym promptem (zadania 5.3 i 11.23, R30);
- limit kroków: `recursionLimit` i limity wywołań (zadanie 11.1);
- subagent z własnym kontekstem, który przy błędzie zwraca `RESEARCH_FAILED` zamiast przerywać bieg (zadanie 11.13);
- wieloagentowość tylko, gdy evale pokażą zysk: R24.

| # | Pozycja | Dlaczego nie | Kiedy wrócić |
|---|---|---|---|
| R34 | Code Mode: model pisze program, który woła narzędzia w sandboxie (`node:vm`, e2b, Cloudflare Sandbox) | Sprawy obsługi to 2–3 wywołania narzędzi, więc mniej rund nic nie daje. Kwoty liczy kod domenowy w groszach (zadanie 2.1), nie program od modelu. Sandbox to nowa powierzchnia ataku, a program od modelu może nieść polecenie wstrzyknięte z bazy wiedzy. `node:vm` nie jest granicą bezpieczeństwa i nie przerywa kodu asynchronicznego. | Gdy pojawią się pytania analityczne po wielu rekordach, np. raport zwrotów z miesiąca. Wtedy hostowany sandbox tylko z narzędziami do odczytu. |
| R35 | Osobny silnik trwałego wykonania (DBOS, Temporal, Inngest, Restate) | Checkpointer LangGraph w Postgresie już zapisuje każdy krok i wznawia bieg po restarcie. Drugi silnik to drugi zapis stanu tej samej rozmowy i druga infrastruktura. | Gdy proces wyjdzie poza jeden graf, np. zwrot czeka na webhook operatora płatności przez kilka dni albo obejmuje kilka systemów z kompensacją. |
| R36 | Własny log zdarzeń w Postgresie i inspektor przez WebSocket | Przebieg biegu pokazują LangSmith i Studio (zadania 1.2 i 9.1), a decyzje i zwroty zapisuje audyt (zadanie 10.2). Własny log dublowałby oba i potrzebowałby własnej retencji. | Gdy pracownicy mają oglądać postęp długich zadań na żywo w produkcie. Wtedy zdarzenia SSE z endpointu rozmowy (zadanie 7.4). |
| R37 | Handoff do osobnego agenta rozliczeń, który jako jedyny ma narzędzie zwrotu | Handoff przekazuje całą rozmowę, razem z treścią z wyników narzędzi, więc wstrzyknięte polecenie dociera do agenta z uprawnieniem. Ochronę daje warunek `when` z zadania 11.15 i HITL, a nie podział agentów. | Gdy zwroty przejmie inny zespół albo system. Wtedy dispatcher (R24). |
| R38 | Wstrzykiwanie awarii zmienną środowiskową w kodzie produkcyjnym (`CHAOS_FAIL`) | Awarie modelu, narzędzi i subagenta testujemy fałszywymi adapterami i `fakeModel().alwaysThrow` (zadania 5.3, 11.10 i 11.13). Przełącznik w kodzie produkcyjnym można włączyć przez pomyłkę. | — |

## 9. Z repozytorium `Hendrixer/background-agents`

Przegląd z 2026-11-27. Zwrot już wykonany przy ponowieniu i warunek zwrotu w chwili zapisu są w zadaniu 11.25. Pakiet decyzji dla osoby zatwierdzającej i eval zgodności odpowiedzi ze skutkiem są w zadaniu 11.26. Unieważnianie zatwierdzenia po zmianie ticketu to punkt T24, a wygasanie zatwierdzeń punkt T23 w `docs/TO-BE-DISCUSSED.md`.

Koncepcje, które projekt już ma:
- stały identyfikator intencji zamiast identyfikatora próby: `refundId` równy `toolCallId` (zadania 5.1 i 5.2);
- zapisana decyzja modelu, której wznowienie nie liczy od nowa: checkpoint po węźle modelu w LangGraph;
- uprawnienia i zatwierdzenie w kodzie, nie w prompcie: `canDecide`, `APPROVAL_POLICY` i warunek `when` (zadania 5.3 i 11.15);
- wąski katalog narzędzi z wynikami jako danymi: zadania 5.2 i 11.8;
- osobna ocena przebiegu i granicy człowieka: `tool_trajectory`, `forbidden_tools` i `approval_expected` (zadania 8.1, 10.8 i 11.19);
- trwałe wykonanie przez Inngest: R35.

| # | Pozycja | Dlaczego nie | Kiedy wrócić |
|---|---|---|---|
| R39 | Agent działający w tle: uruchamiany zdarzeniem (alert, nowy ticket), czekający na kolejne zdarzenia (`waitForEvent`), z jednym biegiem na sprawę, skrzynką zadań dla człowieka i transactional outbox po stronie producenta | Agent obsługi odpowiada pracownikowi w rozmowie, a triage uruchamia endpoint (zadanie 7.6). Nie ma systemu zgłoszeń, który wysyłałby zdarzenia, ani pracy trwającej dłużej niż rozmowa poza czekaniem na zatwierdzenie (już trwałe w checkpointcie). | Gdy triage ma ruszać sam po utworzeniu ticketu w zewnętrznym systemie. Wtedy klucz sprawy równy identyfikatorowi ticketu, deduplikacja zdarzeń po stabilnym identyfikatorze i odczyt bieżącego stanu ticketu po każdym wybudzeniu. |
| R40 | Stan „nieznany wynik” dla efektu zewnętrznego i uzgadnianie przed ponowieniem | Zwrot zapisuje nasze repozytorium, a idempotencja po `refundId` i odczyt w zadaniu 11.25 zawsze pozwalają ustalić wynik. | Przy podłączeniu operatora płatności. Wtedy `refundId` jako klucz idempotencji operatora, a gdy operator go nie obsługuje, zapisany stan `unknown` i zapytanie o status przed ponowieniem. |
| R41 | Model przy kończeniu sprawy deklaruje sukces, a harness sprawdza warunek celu na świeżej obserwacji | Agent obsługi nie ma celu do osiągnięcia w świecie poza zwrotem, a skutek zwrotu podaje wynik narzędzia. Zgodność odpowiedzi z tym wynikiem sprawdza eval z zadania 11.26. | Przy agencie, który sam prowadzi sprawę do rozwiązania, np. ponawia kontakt z klientem aż do zamknięcia ticketu. |

## 10. Z ponownego przeglądu analiz w `docs/` (2026-12-03)

Przegląd sprawdził, czy każdy wniosek z wcześniejszych analiz ma miejsce w planie, tutaj albo w `docs/TO-BE-DISCUSSED.md`. Przyjęte braki są w zadaniu 11.27, w ograniczeniach globalnych etapu 11 i w zadaniach 11.12, 11.15 i 11.22. Pięć analiz po przeglądzie trafiło do `docs/archive/`.

Koncepcje, które projekt już ma:
- `archive/OCENA-I-DOBRE-PRAKTYKI.md`: konfiguracja, fabryki modeli, narzędzia z uprawnieniami w kodzie, retrieval z filtrem tenanta i cytowaniami, ponawianie i fallback, `AppError`, SSE z anulowaniem: zadania 0.2, 0.3, 1.1, 3.1, 5.2, 5.3, 7.4, 10.1, 10.3 i 10.6;
- `archive/OCENA-I-DOBRE-PRAKTYKI.md`, prompt caching: OpenAI buforuje początek promptu sam (ustalenie 35), a zadanie 11.12 pilnuje wspólnego początku promptu;
- `archive/OCENA-LANGCHAIN-NAUKA.md`, sekcja 6: typowany SSE, `contextSchema`, kwoty z kodu, wersje promptów, canary, MCP, limity tur, kontrakt HITL, subagent jako narzędzie, evale z progami: zadania 5.2–5.4, 7.4, 11.1, 11.5, 11.8, 11.13–11.15, 11.19 i 11.23;
- `archive/PORÓWNANIE-LANGCHAINJS-APP-I-PRODUCTION-AI-AGENT.md`: rozłączenie SSE przez `res.on("close")`, cytowania tylko z pobranych źródeł, kontrola dostępu w zapytaniu, idempotencja i audyt zwrotu, retry bez podwójnego ponawiania, przycinanie historii bez rozdzielania par narzędzi, zerowanie pól biegu: etap 10 oraz ustalenia 13 i 23–29;
- `archive/PORÓWNANIE-LANGCHAINJS-APP-I-PRODUCTION-AI-AGENT.md`, limit czasu całego żądania: `RUN_TIMEOUT_MS` (zadanie 7.4), `timeout` modelu (zadanie 1.1) i `statement_timeout` (zadanie 11.27);
- `archive/NESTJS.md`: moduły z `useFactory`, guard, interceptor, filtr wyjątków, `nestjs-pino`, zamknięcie rdzenia przy wyłączeniu: zadania 7.1–7.3 i ustalenia 9–13;
- `LANGGRAPH-I-LANGSMITH.md`, sekcja 3: `PostgresSaver`, HITL z walidacją, time travel, Functional API, `thread_id` z tenantem, `anonymizer` i `hideInputs`: etapy 4–6, zadanie 1.2 i ustalenia 3–5 i 16;
- `PORÓWNANIE-TRZECH-REPO.md`, sekcja 7: wszystkie siedem kroków jest w planie (ograniczenia globalne, etap 4, zadania 7.3, 7.5, 10.2 i 10.5, Odstępstwa).

| # | Pozycja | Dlaczego nie | Kiedy wrócić |
|---|---|---|---|
| R42 | Loader stron WWW i narzędzie pobierające adres URL, z ochroną przed SSRF (tylko HTTPS, lista dozwolonych hostów, `redirect: "error"`, blokada adresów prywatnych) | Baza wiedzy to Markdown z repozytorium, a agent nie pobiera stron (R18). Bez pobierania nie ma powierzchni SSRF. | Gdy pojawi się źródło WWW w ingestion albo narzędzie z adresem URL. Wtedy wszystkie zabezpieczenia z kolumny „Pozycja” i limit rozmiaru odpowiedzi, z testem na adres `169.254.169.254`. |
| R43 | Ingestion PDF i HTML: skany z OCR, czyszczenie według typu pliku, loader z raportem błędów (`loadWithReport`), walidacja metadanych dokumentu przez Zod | Zadanie 3.2 przyjmuje tylko pliki `*.md` do 1 MiB z repozytorium, które przechodzą przegląd przed commitem. | Przy pierwszym źródle w innym formacie. Wtedy raport odrzuconych plików z powodem i schemat metadanych. |
| R44 | Przepisanie zapytania przez LLM przed wyszukiwaniem (query rewrite) | Multi-query z zadania 3.1 już tworzy warianty pytania. Osobne przepisanie to kolejne wywołanie modelu na każde wyszukiwanie. | Gdy eval pokaże pytania z zaimkami odnoszącymi się do wcześniejszej rozmowy („a ten drugi?”), których wyszukiwanie nie znajduje. |
| R45 | `filterMessages` z `@langchain/core` | Historia nie ma typów wiadomości do odfiltrowania. Długość ograniczają `trimMessages` i `summarizationMiddleware` (zadania 5.3 i 11.23). | — |
| R46 | Wymuszone pierwsze wywołanie narzędzia wyszukiwania (`toolChoice`) | Część tur nie potrzebuje bazy wiedzy, np. pytanie o status ticketu. Brak kontekstu kończy się `needsHuman` (zadanie 10.6), a wybór narzędzi sprawdza eval z zadania 11.18. | Gdy eval pokaże odpowiedzi merytoryczne bez wyszukiwania. |
| R47 | Subgrafy oraz osobne grafy LangGraph dla ingestion i retrievalu | Ingestion to deterministyczna funkcja uruchamiana z CLI (zadanie 3.2), a retrieval to pipeline funkcji (zadanie 3.1). Graf dodałby checkpointy bez potrzeby wznowienia. | Gdy ingestion dużego korpusu ma wznawiać się po awarii w połowie. |
| R48 | Konfiguracja grafu w biegu przez `configurable` i `ensureConfiguration` | Konfigurację czyta `loadEnv` raz przy starcie. Różnice między biegami niosą `contextSchema` (zadanie 5.2) i flagi rolloutu (zadanie 11.6). | Gdy Studio ma przełączać model albo prompt dla jednego biegu. |
| R49 | Własny reducer wiadomości i węzeł-router „wyszukaj albo odpowiedz” | `createAgent` sam wybiera narzędzie. Własne reducery są tylko tam, gdzie trzeba (`notes` w zadaniu 6.1). | — |
| R50 | `todoListMiddleware` | Sprawy obsługi to 2–3 kroki, więc lista zadań niczego nie porządkuje (por. R31). | Jak R31. |
| R51 | Osobne middleware do zamiany błędu narzędzia na wiadomość dla modelu | `toolRetryMiddleware` ponawia, a narzędzia same zwracają kody błędów jako treść (`TICKET_NOT_FOUND`, `MCP_TOOL_ERROR`, `RESEARCH_FAILED`). | Gdy narzędzia zaczną rzucać wyjątki, których model nie powinien widzieć jako przerwania biegu. |
| R52 | `providerStrategy` dla structured output | `toolStrategy` działa niezależnie od dostawcy i z `fakeModel` (ustalenia 6 i 7). | Gdy `toolStrategy` da powtarzalne błędy schematu, których natywny tryb dostawcy nie ma. |
| R53 | Deepagents: `CompositeBackend`, `permissions`, system plików i sandbox subagentów | Agent obsługi nie pracuje na plikach. Subagent badawczy z zadania 11.13 tylko czyta bazę wiedzy. | Gdy agent ma tworzyć albo edytować pliki lub prowadzić długie zadania badawcze. |
| R54 | Własna pula połączeń `undici` dla klienta modelu | Domyślny `fetch` w Node ma pulę połączeń. Nie ma pomiaru, który pokazuje problem. | Gdy pomiar pokaże czas zestawiania połączeń albo brak gniazd przy obciążeniu. |
| R55 | Metryki retrievalu recall@k i MRR na oznaczonym zbiorze oraz osobne negatywne przypadki retrievalu | Plan mierzy `must_cite`, `citations_valid` i przypadki spoza bazy (zadania 8.1 i 10.8). Recall wymaga oznaczenia trafnych fragmentów dla każdego pytania, a indeks `v2` (zadanie 11.7) zmienia identyfikatory fragmentów. | Gdy zmiana retrievalu (hybryda, rerank) ma być porównywana bez wywołań modelu. Wtedy zbiór oznaczony po `source_id`, nie po fragmencie. |
| R56 | Monorepo z rdzeniem jako osobnym pakietem (opcja B z ADR 0001) | Nie ma drugiej aplikacji, która importuje rdzeń. Granice z testu architektury pozwalają na to przejście później (ADR 0001). | Gdy druga aplikacja, np. worker, ma używać rdzenia. |
| R57 | Temperatura 0 dla klasyfikacji w grafie triage | Klasyfikacja ma schemat i eval. Temperatura 0 u OpenAI nie daje powtarzalnych wyników, a osobna instancja modelu to więcej konfiguracji. | Jak R33: gdy eval pokaże niestabilną klasyfikację. |
| R58 | Inny port Postgresa w `docker-compose.yml` (np. 5433), żeby nie kolidował z lokalną bazą | `docker-compose.yml` wystawia `5432` i nikt nie zgłosił kolizji. | Przy pierwszej kolizji. Wtedy `${POSTGRES_PORT:-5432}:5432` i ten sam port w `.env.example`. |
| R59 | Bieżąca data w prompcie systemowym | Polityka zwrotów nie zależy od daty (zadanie 2.1), a daty zdarzeń zapisuje kod z `Clock` (zadanie 2.2). Data w prompcie zmieniałaby jego początek co dzień i psuła bufor promptu (zadanie 11.12). | Gdy polityka dostanie termin, np. zwrot do 30 dni. Wtedy termin liczy domena z `Clock`, a nie model. |

## 11. Z repozytorium `mariuszzlotucha/streak-board` (CI/CD i code review, 2026-12-05)

Przyjęte: job `changes` z pomijaniem jobów przy zmianach tylko w dokumentacji, `permissions`, `concurrency`, akcje przypięte do SHA (`.github/workflows/ci.yml`), doradczy przegląd Claude'a na etykietę (`.github/workflows/claude-review.yml`, `.claude/review/claude-review.md`) i Dependabot (`.github/dependabot.yml`). Wymagana bramka `ai-review` z własnym recenzentem: zadanie 11.28 (T25).

Koncepcje, które projekt już ma albo planuje: testy integracyjne z bazą w CI (zadanie 4.1), bramka evali (zadanie 8.3), budowa obrazu Dockera (zadanie 10.9), smoke na działającej aplikacji (etap 11).

| # | Pozycja | Dlaczego nie | Kiedy wrócić |
|---|---|---|---|
| R60 | Job `release`: deploy z zatwierdzeniem w środowisku `production`, migracje przed deployem, tag `production` i sprawdzenie produkcji po wdrożeniu | Szablon nie ma celu wdrożenia (T5 czeka na wybór środowiska). | Po wyborze środowiska w T5. Wtedy migracje przed kodem, tag wdrożonego commita i sprawdzenie `/health` po deployu. |
| R61 | Job `compat`: smoke wdrożonego commita na schemacie z PR | Brak wdrożenia, więc nie ma „wdrożonego” kodu do sprawdzenia. Zgodność kontraktów opisuje `BACKWARD_COMPATIBILITY.md`. | Razem z R60, gdy migracje Postgresa trafią na produkcję przed kodem. |
| R62 | Job `e2e` z Playwrightem | Projekt nie ma interfejsu w przeglądarce. API sprawdzają testy z `tests/unit/api/`. | Gdy powstanie UI. |
| R63 | Sprawdzenie kontrastu tokenów, `astro check`, świeżość typów Supabase, `migration-guard` | Dotyczą Astro, Supabase i stylów, których projekt nie ma. | Nie dotyczy, chyba że projekt dostanie te technologie. |

## 12. Z OWASP Top 10 for LLM Applications 2025 (2026-12-10)

Przyjęte: mapa LLM01–LLM10 w `docs/THREAT-MODEL.md` (sekcja „OWASP LLM Top 10 (2025)”) z testem `tests/unit/docs/threat-model.test.ts`. Luki bez decyzji: zadanie 11.29 (dokładne wersje pakietów, akcje przypięte do SHA we wszystkich workflow, lista narzędzi agenta względem `APPROVAL_POLICY`, adres źródła tylko `http` i `https`, kontrakt renderowania odpowiedzi, audyt ingestion). Strumień `token` przed walidacją odpowiedzi: T33.

Koncepcje, które projekt już ma albo planuje: prompt injection (LLM01) w T3 i zadaniu 11.8, ujawnienie danych wrażliwych (LLM02) w T28 i T29, wyciek promptu systemowego (LLM07) w zadaniu 11.8, słabości wektorów i embeddingów (LLM08) w T4, dezinformacja (LLM09) w T8, nieograniczone zużycie (LLM10) w T16 i T30, niezaufane wyniki narzędzi MCP w zadaniu 11.15.

| # | Pozycja | Dlaczego nie | Kiedy wrócić |
|---|---|---|---|
| R64 | Wymóg snapshotu z datą w nazwie `MODEL` i `EMBEDDING_MODEL` w `loadEnv` | Konwencje nazw różnią się między dostawcami: OpenRouter ma własne nazwy, a modele embeddingów zwykle nie mają dat. `.env.example` już podaje snapshot (`openai:gpt-4.1-mini-2025-04-14`). | Gdy eval albo incydent pokaże zmianę zachowania po cichej podmianie modelu za aliasem. |
| R65 | SBOM, provenance i `npm audit` w CI | Zależności są przypięte do dokładnych wersji, a lockfile i Dependabot je aktualizują. Szablon nie publikuje jeszcze artefaktu, do którego SBOM i provenance by się odnosiły. | Przy publikacji obrazu do GHCR (zadanie 11.21, S-26). |
| R66 | Skan treści bazy wiedzy na ukryte instrukcje (heurystyka albo model-klasyfikator) przy ingestion | Heurystyka daje fałszywe poczucie bezpieczeństwa, a klasyfikator to kolejny model z własnymi błędami. Skutek wstrzykniętej instrukcji ograniczają bloki `<document>` (zadanie 11.8), zwrot tylko na polecenie pracownika i HITL (T3, opcja 5). Zaufanie do treści: T3. | Gdy bazę wiedzy zaczną zasilać źródła spoza firmy albo treści bez przeglądu, czyli gdy opcja 4 z T3 przestanie wystarczać. |
