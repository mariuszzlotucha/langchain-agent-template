# Odrzucone

Data: 2026-11-27.

Ten dokument wymienia pozycje, których plan implementacji celowo nie zawiera. Każda pozycja ma powód i warunek, przy którym warto do niej wrócić.

Źródła pozycji:
- `docs/DO-ZROBIENIA-WZGLĘDEM-OGŁOSZENIA-AI-ENGINEER.md`;
- wcześniejsze przeglądy w `docs/`, głównie `OCENA-I-DOBRE-PRAKTYKI.md` i `OCENA-LANGCHAIN-NAUKA.md`.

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

Numery punktów odnoszą się do `docs/OCENA-I-DOBRE-PRAKTYKI.md`, sekcja 7.1, chyba że podano inaczej.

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
| R23 | Rejestr agentów z `GET /agents` (`OCENA-LANGCHAIN-NAUKA.md`, sekcja 6, p. 1) | API ma jednego agenta rozmowy. | Gdy klient będzie wybierał spośród kilku agentów. |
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
