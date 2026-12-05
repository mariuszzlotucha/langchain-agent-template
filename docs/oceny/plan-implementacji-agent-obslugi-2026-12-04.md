---
agent: agent obsługi zgłoszeń (support agent + graf triage) według planu implementacji
sources: [docs/plan-implementacji/README.md, docs/plan-implementacji/zasady.md, docs/plan-implementacji/ustalenia.md, docs/plan-implementacji/mapa-plikow.md, docs/plan-implementacji/rerank.md, docs/plan-implementacji/etap-00-fundament.md, docs/plan-implementacji/etap-01-modele-obserwowalnosc-kompozycja.md, docs/plan-implementacji/etap-02-domena-porty-watki.md, docs/plan-implementacji/etap-03-retrieval-ingestion.md, docs/plan-implementacji/etap-04-postgres.md, docs/plan-implementacji/etap-05-agent.md, docs/plan-implementacji/etap-06-graf-triage.md, docs/plan-implementacji/etap-07-api-nestjs.md, docs/plan-implementacji/etap-08-ewaluacje-ci.md, docs/plan-implementacji/etap-09-studio-dokumentacja.md, docs/plan-implementacji/etap-10-uzupelnienia-po-przegladzie.md, docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md, CLAUDE.md]
material: [description, tools, mcp-config, evals]
risk_class: high
date: 2026-12-04
skill: mz-agent-eval
---

# Ocena agenta: agent obsługi zgłoszeń według planu implementacji

Ocena dotyczy agenta w stanie docelowym po etapie 11. Materiał to plan, a nie kod: prompt systemowy jest opisany punktami (`etap-05-agent.md:185-191`), a nie podany dosłownie. Raport leży w `docs/oceny/` na prośbę użytkownika, a nie w `context/audits/agents/`.

## Profil

| Pole | Wartość | Źródło |
| --- | --- | --- |
| Rola i użytkownik | Asystent pracownika obsługi zgłoszeń: pytania do bazy wiedzy, stan ticketu, zwroty z zatwierdzeniem. Obok osobny graf triage ticketów. | `etap-10-uzupelnienia-po-przegladzie.md:162`, `README.md:5` |
| Użytkownicy i dane | Wielu użytkowników i wielu tenantów. Tickety i baza wiedzy należą do tenanta, rozmowy do użytkownika (`thread_id` z `userIdHash`). | `etap-02-domena-porty-watki.md:107`, `etap-03-retrieval-ingestion.md:17` |
| Domena | Obsługa klienta: zwroty, dostawa, reklamacje, faktury | `etap-08-ewaluacje-ci.md:39` |
| Narzędzia / integracje | `search_knowledge_base`, `get_ticket`, `request_refund`, `save_user_preference`, `research_knowledge_base` (subagent), narzędzia MCP z listy dozwolonych; własny serwer MCP z wyszukiwaniem | `etap-05-agent.md:70`, `etap-11-uzupelnienia-ogloszenia.md:1061,1172,1119` |
| Tryb | zapis: zwroty, preferencje, audyt | `etap-05-agent.md:86-91` |
| Akcje nieodwracalne | zwrot pieniędzy (płatność) | `etap-05-agent.md:105-107` |
| Pętla czy workflow | Agent ReAct (`createAgent`) dla rozmowy, graf (workflow) dla triage, Functional API dla zwrotu | `etap-11-uzupelnienia-ogloszenia.md:1648-1656` |
| Pojedynczy / multi-agent | Agent główny i subagent badawczy jako narzędzie | `etap-11-uzupelnienia-ogloszenia.md:1053-1057` |
| Pamięć i RAG | Checkpointy w Postgres, preferencje w `PostgresStore`, RAG na pgvector z hybrydą, rerankiem i wersjami indeksu | `etap-04-postgres.md:51`, `etap-11-uzupelnienia-ogloszenia.md:531-838` |
| Kanał i długość tury | API z SSE (czat na żywo w UI klienta API); tury od kilku do kilkudziesięciu sekund (`RUN_TIMEOUT_MS` 120 s, do 8 wywołań modelu) | `etap-07-api-nestjs.md:156-241`, `etap-00-fundament.md:117` |
| Języki | polski i angielski | `etap-05-agent.md:180-181` |
| Klasa ryzyka | high — agent wykonuje zwroty pieniędzy, część bez zatwierdzenia (poniżej limitu) | `etap-11-uzupelnienia-ogloszenia.md:80` |

Ograniczenia materiału: prompt systemowy i opisy narzędzi są opisane, a nie zacytowane, więc `A1` i `R10` oceniam z opisu. Plan nie mówi nic o miejscu przetwarzania danych (`S4`). `CLAUDE.md` wstrzymuje testy (kamień M-1), więc część ochron, które plan sprawdza testami (Review Focus), w praktyce sprawdza tylko `curl`. `CLAUDE.md` nie ma listy znanych ograniczeń; regułę „Na razie bez testów” przypisuję do `R8` i `E1`.

## Scorecard

| ID | Check | Verdict | Dowód | Uwaga |
| --- | --- | --- | --- | --- |
| S1 | Czy agent jest potrzebny | PASS | [src: etap-11-uzupelnienia-ogloszenia.md:1648-1656] | Mapa wzorców dzieli pracę: triage i zwrot to workflow, rozmowa to agent. |
| S2 | Podział ról | PASS | [src: etap-11-uzupelnienia-ogloszenia.md:1053-1057] | Subagent badawczy ma tylko wyszukiwanie i własne limity. |
| S3 | Klasa modelu a koszt błędu | PARTIAL | [src: etap-00-fundament.md:112-114] „`openai:gpt-4.1-mini`” | Domyślny agent to model mini, ale ma bramkę człowieka przy zwrocie. Nie ma routera prostych i trudnych zapytań. |
| S4 | Uzasadnienie hostingu | UNKNOWN | brak w materiale | Środowisko docelowe to otwarty punkt T5. O miejscu przetwarzania danych plan milczy. |
| A1 | Opisy narzędzi jako instrukcje z przykładami | PARTIAL | [src: etap-05-agent.md:86-91], [src: etap-11-uzupelnienia-ogloszenia.md:1085,1627] | Schematy są ścisłe (regex, liczby całkowite, jednostka „grosze”). Opis „kiedy użyć” ma tylko wybór search/research w prompcie. Żadne narzędzie nie ma przykładowego wywołania. |
| A2 | Stan jako uchwyty | PASS | [src: etap-07-api-nestjs.md:262], [src: etap-05-agent.md:106] | `conversationId`, `interruptId`, `runId`, `refundId = toolCallId`; stan w checkpointerze. |
| A3 | Integracje za standardem (MCP) | PASS | [src: etap-11-uzupelnienia-ogloszenia.md:1128-1134,1171] | Zewnętrzne systemy przez MCP: klient przez streamable HTTP, serwer przez stdio. Własne systemy za portami. |
| A4 | Limit pętli i warunek stopu | PARTIAL | [src: etap-05-agent.md:162-164], [src: etap-11-uzupelnienia-ogloszenia.md:195-203] | Limity: 8 wywołań modelu, 12 wywołań narzędzi, 1 zwrot na bieg, `recursionLimit` 25; stop: `support_answer`. `toolRetryMiddleware` ponawia 2 razy w kodzie, ale potem model może wołać to samo zepsute narzędzie aż do limitu 12. Nie ma licznika kolejnych błędów, który każe skończyć z zebranymi danymi. |
| A5 | Mały zestaw narzędzi | PASS | [src: mapa-plikow.md:24] „4 narzędzia” | 5 narzędzi wbudowanych i lista dozwolonych MCP. |
| A6 | Małe narzędzia | PASS | [src: etap-05-agent.md:86-91] | Odczyt, wyszukiwanie, jedna akcja. |
| A7 | Kroki nieodwracalne nie do pominięcia | PASS | [src: etap-05-agent.md:172-177], [src: etap-10-uzupelnienia-po-przegladzie.md:29], [src: etap-06-graf-triage.md:45-49] | Przerwanie HITL to przejście w grafie, uprawnienia sprawdza kod narzędzia, efekty triage dopiero po `interrupt`. |
| A8 | Szybka pierwsza odpowiedź (chat) | PARTIAL | [src: etap-07-api-nestjs.md:191-196], [src: etap-11-uzupelnienia-ogloszenia.md:303,362] | Są zdarzenia `progress` i `tool_call` oraz metryka czasu do pierwszego zdarzenia. Odpowiedź przychodzi jednak jako argumenty `support_answer` (`toolStrategy`), a `token` powstaje tylko z tekstu, więc treść odpowiedzi klient widzi dopiero w `final`. Materiał nie nazywa tego problemem, więc bez poprawki. |
| C1 | Higiena kontekstu | PASS | [src: etap-05-agent.md:161,166], [src: etap-11-uzupelnienia-ogloszenia.md:998-1013] | Podsumowanie od 6000 tokenów, przycinanie do 12000, budżet RAG, `lastInputTokens` z ostatniego kroku. Próg liczy listę wiadomości, a nie sumę kroków. Do sprawdzenia: czy `input_tokens` z `@langchain/anthropic` zawiera tokeny z cache (dotyczy tylko `contextUsedPercent`). |
| C2 | Cache promptu | PARTIAL | [src: etap-11-uzupelnienia-ogloszenia.md:1018] | Stały początek promptu jest zaprojektowany pod automatyczny cache OpenAI. Dla Anthropic brakuje znaczników `cache_control`. |
| C3 | Budżet tokenów | PASS | [src: etap-11-uzupelnienia-ogloszenia.md:914-955] | Budżet biegu i dzienny budżet tenanta. Brak wykrywania powtórzonych identycznych wywołań. |
| C4 | Routing tani/silny | PARTIAL | [src: etap-04-postgres.md:105], [src: etap-11-uzupelnienia-ogloszenia.md:811,1063] | Model `utility` do multi-query, rerankingu, subagenta i klasyfikacji. Rozmowa zawsze idzie do jednego modelu. |
| C5 | Precyzyjny retrieval | PASS | [src: etap-03-retrieval-ingestion.md:35-47], [src: etap-11-uzupelnienia-ogloszenia.md:679-690,814-818] | top-k 5, próg, RRF, hybryda, rerank z fallbackiem, podział po nagłówkach. `rerank.md` zastąpione przez 11.9. |
| C6 | Trwała wiedza w pamięci | PASS | [src: etap-02-domena-porty-watki.md:74-85], [src: etap-05-agent.md:165] | Preferencje w store, wczytywane do promptu. Bez danych osobowych. |
| R1 | Dozwolone „nie wiem” | PASS | [src: etap-05-agent.md:190], [src: etap-10-uzupelnienia-po-przegladzie.md:344-346] | `needsHuman` przy braku kontekstu, wymuszane też kodem. |
| R2 | Ugruntowanie z cytowaniami | PASS | [src: etap-05-agent.md:298-300], [src: etap-10-uzupelnienia-po-przegladzie.md:344], [src: etap-11-uzupelnienia-ogloszenia.md:263] | Cytaty `[S1]`, walidacja identyfikatorów, unikalne źródła w turze. |
| R3 | Walidacja wyjścia | PASS | [src: etap-05-agent.md:262-266], [src: ustalenia.md:11], [src: etap-11-uzupelnienia-ogloszenia.md:29] | Zod na argumentach i odpowiedzi; błąd parsowania wraca do modelu. |
| R4 | Bramka człowieka | PASS | [src: etap-05-agent.md:172-177], [src: etap-11-uzupelnienia-ogloszenia.md:1184-1207] | HITL `per_call` powyżej limitu; poniżej limitu tylko na polecenie pracownika i bez niezaufanych narzędzi w turze. Jedna decyzja na jedno wywołanie, więc sygnał stop między krokami nie jest potrzebny. |
| R5 | Niezależny weryfikator | PARTIAL | [src: etap-05-agent.md:298-304], [src: etap-11-uzupelnienia-ogloszenia.md:1839-1849] | Cytowania sprawdza kod przed klientem. Zgodność „zwrot wykonany” z wynikiem narzędzia sprawdza tylko eval (`refund_claim_consistent`), a nie bieg produkcyjny. |
| R6 | Wyniki narzędzi jako niezaufane | PARTIAL | [src: etap-11-uzupelnienia-ogloszenia.md:718-745,1197-1201], [src: etap-05-agent.md:89] | Dokumenty i MCP są owinięte i przycięte. Temat ticketu pisze klient (Review Focus 16, `etap-11-uzupelnienia-ogloszenia.md:123`), a `get_ticket` zwraca go w zwykłym JSON, a `classify` i `draft_reply` dostają go bez oznaczenia jako dane. |
| R7 | Najmniejsze uprawnienia | PARTIAL | [src: etap-11-uzupelnienia-ogloszenia.md:1189,1200-1201] | Narzędzia MCP (niezaufane) są w tym samym agencie co `request_refund`. Ryzyko ogranicza reguła „zwrot po MCP zawsze z zatwierdzeniem”, ale to druga linia, a nie rozdzielenie. |
| R8 | Idempotentne zapisy | PARTIAL | [src: etap-11-uzupelnienia-ogloszenia.md:1786-1804], [src: etap-07-api-nestjs.md:135-141], [src: CLAUDE.md] „Testów nie piszemy i nie uruchamiamy” | Projekt jest mocny: `refundId`, `Idempotency-Key`, sekcja krytyczna, odtworzenie wyniku. Wyścigi (RF1, RF2, RF19, RF20) plan sprawdza testami, a te są wstrzymane. `curl` nie pokaże wyścigu dwóch żądań. |
| R9 | Informacja zwrotna po guardrailu | PASS | [src: etap-05-agent.md:134-137], [src: etap-11-uzupelnienia-ogloszenia.md:1735-1738] | Komunikat z limitem i poprawką; komunikat odrzucenia mówi modelowi, co powiedzieć. |
| R10 | Granice zakresu | PARTIAL | [src: etap-05-agent.md:185-191], [src: etap-10-uzupelnienia-po-przegladzie.md:451] | Pytania spoza domeny mają eval z `expectNeedsHuman`, ale prompt nie wymienia, czego agent nie robi. |
| R11 | Rozłączenie i wiadomości w trakcie tury (chat) | FAIL | [src: zasady.md:32-41], [src: etap-07-api-nestjs.md:210-216] | Zamknięcie karty przerywa bieg, odpowiedź przepada. Druga wiadomość w trakcie biegu dostaje `409 THREAD_BUSY`, nie trafia do kolejki. To świadoma decyzja (koszt), więc poprawka czeka. |
| R12 | Dostęp tylko do własnych danych | PASS | [src: etap-07-api-nestjs.md:104-111], [src: etap-05-agent.md:84], [src: etap-03-retrieval-ingestion.md:17], [src: etap-11-uzupelnienia-ogloszenia.md:1286] | Tożsamość z guarda, kontekst narzędzi z konfiguracji biegu (nie z argumentów modelu), retrieval filtruje po tenancie, wątek zawiera `userIdHash`, token feedbacku wiąże bieg z rozmową. Guard z kluczem API i nagłówkami to atrapa do podmiany na JWT (`etap-07-api-nestjs.md:111`). Studio bez `roles` nie ma uprawnień (`etap-10-uzupelnienia-po-przegladzie.md:189`). |
| E1 | Zbiór regresyjny | PASS | [src: etap-08-ewaluacje-ci.md:50-53], [src: etap-11-uzupelnienia-ogloszenia.md:1409-1412,1479] | `support-qa` ≥ 15, wybór narzędzi ≥ 20, zachowanie ≥ 10, bramka w CI. Do sprawdzenia: czy decyzja M-1 obejmuje też evale. |
| E2 | Automatyczna ocena | PASS | [src: etap-08-ewaluacje-ci.md:16-25], [src: etap-11-uzupelnienia-ogloszenia.md:1886-1894] | Sędzia ugruntowania z uzasadnieniem przed werdyktem i ewaluatory skryptowe. |
| E3 | Tracing i alert | PASS | [src: etap-01-modele-obserwowalnosc-kompozycja.md:51-54], [src: etap-11-uzupelnienia-ogloszenia.md:506-507,1517-1528] | LangSmith z anonimizacją, metadane wersji, metryki i alerty. Agent czatowy, więc alert o nieukończonym biegu: N/A. |
| E4 | Błędy z produkcji zasilają evale | PARTIAL | [src: etap-11-uzupelnienia-ogloszenia.md:1253-1290,1700] | Jest feedback `user_score` i przejście capability → regression. Nie ma próbkowania zakończonych rozmów przez sędziego ani procedury „zła ocena → nowy przykład”. |
| E5 | Długa praca asynchronicznie | PASS | [src: etap-07-api-nestjs.md:262-263], [src: etap-07-api-nestjs.md:304-305] | Zatwierdzenia i eskalacja czekają w checkpoincie; `GET` pokazuje stan. |
| E6 | Wersje promptów i wycofanie | PASS | [src: etap-11-uzupelnienia-ogloszenia.md:497-520,1544] | Rejestr z plikiem blokady, wersja w trace i w eksperymentach, wycofanie przez `git revert` w runbooku. |

### Podsumowanie obszarów

| Obszar | PASS | PARTIAL | FAIL | UNKNOWN | N/A |
| --- | --- | --- | --- | --- | --- |
| S Wybór | 2 | 1 | 0 | 1 | 0 |
| A Architektura | 5 | 3 | 0 | 0 | 0 |
| C Kontekst i koszt | 4 | 2 | 0 | 0 | 0 |
| R Niezawodność | 6 | 5 | 1 | 0 | 0 |
| E Evale i observability | 5 | 1 | 0 | 0 | 0 |

### Antywzorce

- Retry loop (częściowo): `toolRetryMiddleware` ma licznik w kodzie (`etap-05-agent.md:170`), ale po nim model może ponawiać to samo wywołanie aż do `toolRunLimit: 12`. Nie ma licznika kolejnych błędów, który kończy pętlę odpowiedzią.
- Pozostałych antywzorców nie wykryto. Narzędzia MCP obok `request_refund` to problem `R7`, a nie „too-wide context”: agent używa obu.

## Poprawki (ranking)

| # | Check | Co zmienić | Gdzie | Wysiłek | Dlaczego teraz |
| --- | --- | --- | --- | --- | --- |
| 1 | R7 | Narzędzia MCP przenieść do subagenta tylko do odczytu, jak `research_knowledge_base` w 11.13. Agent główny dostaje jedno narzędzie z wynikiem owiniętym jako dane. Reguła z 11.15 zostaje jako druga linia. | kod (zadania 11.13, 11.15) | M | Niezaufany wynik i narzędzie płatności są dziś w jednej pętli. Bramka zależy od poprawnego wykrycia tury. |
| 2 | R6 | Temat ticketu oznaczyć jako dane: w wyniku `get_ticket` i w wejściu `classify` i `draft_reply` przez `formatDocumentsForModel` albo osobny blok „dane klienta”. Dodać przykład evalu z poleceniem w temacie ticketu. | kod (5.2, 6.1, 11.8), dataset evali | S | Review Focus 16 nazywa temat ticketu źródłem wstrzyknięcia. Plan chroni przed nim tylko zwrot, a nie odpowiedź i triage. |
| 3 | R8 | Decyzja właściciela. Reguła: „Na razie bez testów … Testów nie piszemy i nie uruchamiamy”. Propozycja: wyjątek dla trzech testów wyścigów (RF2 podwójne zatwierdzenie, RF19 ponowienie po pełnym zwrocie, RF20 równoległe zwroty) przed pierwszym prawdziwym zwrotem. | `docs/TO-BE-DISCUSSED.md` (nowy `T<n>`) | S | Ręczny `curl` nie wywoła wyścigu, a jego skutek to podwójna wypłata. |
| 4 | A4 | Licznik kolejnych błędów w kodzie: middleware `wrapToolCall` liczy kolejne `ToolMessage` ze `status: "error"` dla tej samej nazwy narzędzia w biegu. Po 3 zwraca błąd końcowy „nie ponawiaj, odpowiedz z danych, które masz”. Jednostka: wywołania narzędzia w biegu. Limity `toolRunLimit: 12` (wywołania narzędzi) i `modelRunLimit: 8` (wywołania modelu) zostają. | kod (`src/middleware/`, zadanie 5.3, 11.1) | S | Dziś pętla kończy się wyczerpaniem limitu i `RUN_LIMIT_EXCEEDED`, a nie odpowiedzią. |
| 5 | R5 | W `finalizeSupportAnswer` użyć `REFUND_CLAIM_REGEX` z 11.26 także w biegu: odpowiedź mówi o wykonanym zwrocie, a w turze nie ma `ToolMessage` zaczynającego się od `REFUND_EXECUTED` → `needsHuman: true` i nowe ostrzeżenie. | kod (`finalize.ts`, zadanie 11.26) | S | Eval łapie ten błąd przed PR, ale nie chroni pracownika na produkcji. |
| 6 | A1 | W opisie każdego narzędzia dopisać, kiedy go użyć, i jeden przykład wywołania, np. `get_ticket`: „pracownik pisze »zgłoszenie T-1001« → `{ ticketId: "T-1001" }`”. Plan opisuje dziś tylko jednostkę kwoty i powód zwrotu. | opis narzędzia (zadanie 5.2) | S | Eval wyboru narzędzi (11.18) zmierzy efekt. |
| 7 | E4 | Ewaluatory online w LangSmith na próbce około 10% rozmów (ugruntowanie, zgodność zwrotu ze skutkiem), wyniki według `promptVersion`. W runbooku procedura: `user_score = 0` → kandydat do zbioru `capability`. | config LangSmith, `docs/RUNBOOK.md` (11.16, 11.20) | M | Feedback zbierają tylko pracownicy, którzy klikną ocenę. Próbka znajduje błędy bez skarg. |

Odłożone:
- `R11` — check czatowy, nieobowiązkowy. Przerwanie biegu przy zamknięciu karty i `409` dla drugiej wiadomości to decyzje planu (`zasady.md:32-41`).
- `S4` — nieobowiązkowy w tej klasie; do weryfikacji z właścicielem razem z T5.
- `C2`, `C4`, `R10` — nieobowiązkowe; `C2` wraca przy wyborze Anthropic jako głównego dostawcy.

## Nowe feature'y

| # | F-ID | Feature | Co daje użytkownikowi | Wysiłek | Guardrail w parze |
| --- | --- | --- | --- | --- | --- |
| 1 | F-14.6 | Kontekst bieżącej strony (`get_current_page`) | UI podaje ticket, który pracownik ma otwarty, w kontekście biegu (nie w argumentach modelu). Pracownik nie przepisuje numeru. Ten kontekst nie liczy się jako polecenie zwrotu w `humanAuthorizedRefund`. | S | n/d (odczyt) |
| 2 | F-6.11 | Odpowiedź na „skąd to?” | Odpowiedzi o tickecie wskazują pole z wyniku `get_ticket` (np. `remainingRefundableMinor`), tak jak cytaty `[S1]` wskazują fragment bazy wiedzy. | M | n/d (odczyt) |
| 3 | F-8.3 | Najwyżej 3 pytania doprecyzowujące | Gdy brakuje numeru ticketu albo kwoty, agent pyta krótko i nie zamienia rozmowy w przesłuchanie. | S | G-15 |
| 4 | F-3.9 | Menu „Co dalej?” | Zdarzenie `final` podsuwa następne kroki (zatwierdź, eskaluj, szkic odpowiedzi). Kroki idą przez istniejące endpointy z HITL. | S | G-7 |
| 5 | F-14.4 | Komponenty UI zamiast tekstu (`render_view`) | Karta ticketu i karta zatwierdzenia jako zdarzenia SSE z danymi, a nie akapit tekstu. | M | n/d (odczyt) |
| 6 | F-1.10 | Gmail tylko na wyraźną prośbę | Szkic odpowiedzi z triage (`draftReply`) trafia jako szkic e-maila do klienta; wysyła pracownik. | L | G-13, G-8 |

### Poza katalogiem

- [pomysł modelu] Strumieniowanie pola `answer` z częściowych argumentów `support_answer`. Dziś przy `toolStrategy` treść odpowiedzi pojawia się dopiero w `final` (`A8`).
- [pomysł modelu] Wykrywanie identycznych wywołań narzędzia (ta sama nazwa i argumenty 3 razy w biegu) w tym samym middleware co poprawka 4 (`C3`).

## Do weryfikacji z właścicielem

- Czy decyzja M-1 („bez testów”) obejmuje też evale z etapów 8 i 11 (`E1`), czy tylko testy Vitest.
- Wyjątek od M-1 dla testów wyścigów zwrotu (poprawka 3, `R8`).
- `S4`: gdzie mogą być przetwarzane dane klientów i rozmowy (punkt T5).
- `C1`: czy `usage_metadata.input_tokens` z `@langchain/anthropic` 1.6.7 zawiera tokeny z cache; od tego zależy `contextUsedPercent` w zdarzeniu `usage`.
