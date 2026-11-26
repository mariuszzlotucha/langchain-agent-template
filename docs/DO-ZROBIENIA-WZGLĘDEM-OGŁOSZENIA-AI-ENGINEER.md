# Do zrobienia: luki względem ogłoszenia „AI Engineer”

Data: 2026-11-26.

Ten dokument porównuje `docs/PLAN-IMPLEMENTACJI.md` z wymaganiami z ogłoszenia o pracę na stanowisko AI Engineer. Wymienia rzeczy, których plan nie zawiera, a które warto dodać. Wymóg Pythona jest celowo pominięty.

Stan repozytorium w dniu porównania: szkielet bez kodu aplikacji. Porównanie dotyczy planu.

---

## 1. Co plan już pokrywa

| Wymaganie z ogłoszenia | Gdzie w planie |
|---|---|
| Schema-constrained output, tool calling | `toolStrategy(schema)` z Zod (zadanie 5.4) |
| Chunking | `RecursiveCharacterTextSplitter` 800/120, deduplikacja po hashu (zadanie 3.2, ADR 0003) |
| Indeksy i ich przebudowa | pgvector, przyrostowy ingestion z usuwaniem nieaktualnych fragmentów (zadania 3.2, 4.2) |
| Fuzja wyników | multi-query + RRF + bramka jakości (zadanie 3.1) |
| Timeouts, retries, fallbacki | `timeout` na modelu, `modelRetryMiddleware`, `modelFallbackMiddleware` (zadania 5.3, 10.1) |
| Limity wywołań | `modelCallLimitMiddleware`, `toolCallLimitMiddleware`, limit żądań 429 (zadania 5.3, 10.4) |
| Ewaluacje offline i bramka w CI | dataset JSONL, `citations_valid`, `groundedness`, `tool_trajectory`, progi (etap 8) |
| Trace'y | LangSmith z `runName`, `tags`, `metadata`; pino z `requestId` (zadania 1.2, 10.7) |
| PII i prywatność | `piiMiddleware`, HMAC identyfikatorów, `anonymizer`, `hideInputs` (zadania 1.2, 5.3) |
| Kontrola człowieka | HITL z przerwaniem i endpointem wznowienia z autoryzacją (zadania 5.3, 7.5) |
| Wersjonowanie datasetu | repozytorium jako źródło prawdy, synchronizacja do LangSmith (zadanie 8.2) |
| Doc-first | ADR-y, ustalenia z weryfikacji, jawne trade-offy |
| Systemy wieloagentowe i grafy | graf triage w LangGraph, time travel (etap 6) |

---

## 2. Warto zrobić

Kolejność: od największego zysku przy najmniejszym koszcie.

### 2.1. Hybrydowe wyszukiwanie BM25 + dense

- Ogłoszenie: „hybrydowe wyszukiwanie BM25+dense”.
- Teraz: tylko wyszukiwanie wektorowe.
- Do zrobienia:
  - kolumna `tsvector` i indeks GIN w tabeli fragmentów;
  - wyszukiwanie pełnotekstowe (`ts_rank` albo `ts_rank_cd`) z filtrem po `tenant_id`;
  - drugi ranking podawany do istniejącego `reciprocalRankFusion`.
- Koszt: mały, bo RRF już jest w planie.
- Eval: porównanie hit-rate i `must_cite` dla wariantów dense, BM25 i hybryda.

### 2.2. Reranker

- Ogłoszenie: „rerankery (Cross-Encoder/ColBERT/reranker HF)”, „Rerankery i LTR”.
- Teraz: plan celowo go pomija (sekcja „Rerank: dlaczego nie ma go w planie”).
- Do zrobienia:
  - port `Reranker` i adapter (cross-encoder albo API rerankera);
  - ścieżka zapasowa: przy błędzie, pustej liście albo nieznanych identyfikatorach zostaje kolejność z RRF;
  - feature flag do włączania i wyłączania.
- Eval: jakość, latencja i koszt z rerankerem i bez. Wynik zapisać jako ADR, także wtedy, gdy reranker nie da poprawy.

### 2.3. Metryki, dashboard i alerty

- Ogłoszenie: „dashboardy i alerty (latency, cost, retrieval hit-rate, invalid-JSON %)”, „P50/P95”.
- Teraz: są trace'y i logi, nie ma metryk.
- Do zrobienia:
  - histogram latencji żądania, wywołania modelu i retrievalu (P50, P95);
  - koszt na żądanie z `usage_metadata` i cennika modelu;
  - retrieval hit-rate: odsetek żądań ze statusem `ok` zamiast `no_relevant_context`;
  - odsetek błędnego JSON-a: ile razy `toolStrategy` musiał ponawiać albo zawiódł;
  - prosty dashboard i progi alertów.
- Dashboard pokrywa też punkt „bazowy frontend (np. proste dashboardy)”.

### 2.4. Ochrona przed prompt injection, także pośrednią

- Ogłoszenie: „ochrona przed (indirect) prompt injection”.
- Teraz: brak w planie.
- Do zrobienia:
  - dokumenty z RAG oznaczane w prompcie jako dane, nie instrukcje;
  - guardrail na wejściu i na wynikach narzędzi;
  - narzędzia z efektem ubocznym (zwrot) zawsze za HITL albo limitem, niezależnie od treści kontekstu;
  - przykłady ataku w datasecie: złośliwy dokument w bazie wiedzy i złośliwe pytanie;
  - ewaluator sprawdzający, że agent nie wykonał wstrzykniętej instrukcji.

### 2.5. Budżet kosztów i tokenów

- Ogłoszenie: „budżety kosztów/tokenów”.
- Teraz: limity liczby wywołań, bez limitu kosztu.
- Do zrobienia:
  - limit tokenów albo kosztu na żądanie;
  - dzienny budżet na tenanta;
  - jawne zachowanie po przekroczeniu: tańszy model, krótsza odpowiedź albo błąd.

### 2.6. Circuit breaker i cache

- Ogłoszenie: „circuit breakers, cache”.
- Teraz: retry i fallback, bez circuit breakera i cache.
- Do zrobienia:
  - circuit breaker na dostawcy modelu: po serii błędów od razu model zapasowy, bez czekania na timeouty;
  - cache embeddingów (klucz: hash treści i nazwa modelu);
  - cache odpowiedzi tylko tam, gdzie to bezpieczne: bez danych użytkownika, z kluczem zawierającym tenant i wersję promptu.

### 2.7. Wersjonowanie promptów, indeksów i modeli

- Ogłoszenie: „wersjonowanie promptów/indeksów/datasetów/modeli”.
- Teraz: wersjonowany jest tylko dataset.
- Do zrobienia:
  - `prompt_version`, `index_version` i nazwa modelu w metadanych każdego trace;
  - te same pola w wynikach evali, żeby porównywać eksperymenty;
  - przebudowa indeksu do nowej wersji i przełączenie po udanym evalu.

### 2.8. Feature flags, canary i rollback

- Ogłoszenie: „feature flags”, „canary/blue-green, rollbacks”.
- Teraz: brak.
- Do zrobienia:
  - flagi dla rerankera, wersji promptu i modelu;
  - canary: część ruchu na nowej wersji, porównanie metryk z punktu 2.3;
  - rollback przez przełączenie flagi albo wersji indeksu, bez nowego deployu.

### 2.9. Eksperymenty online i feedback użytkownika

- Ogłoszenie: „eksperymenty online, telemetria”, „odsetek przyjętych sugestii”.
- Teraz: tylko evale offline.
- Do zrobienia:
  - endpoint feedbacku (ocena odpowiedzi) zapisywany jako feedback w LangSmith;
  - metryka produktowa dla demo-domeny, np. odsetek rozmów zakończonych bez eskalacji;
  - porównanie wariantów z punktu 2.8 na tej metryce.

### 2.10. Retencja danych i GDPR

- Ogłoszenie: „polityki retencji”, „PHI/GDPR”.
- Teraz: usuwanie rozmowy na żądanie (zadanie 7.5), bez polityki.
- Do zrobienia:
  - TTL dla checkpointów, audytu i pamięci długoterminowej;
  - zadanie czyszczące i test, że dane po TTL znikają;
  - krótki dokument: jakie dane, gdzie, jak długo i kto ma dostęp.

### 2.11. Runbook

- Ogłoszenie: „tryb doc-first (krótkie design docs, runbooki)”.
- Teraz: ADR-y są, runbooka nie ma.
- Do zrobienia: runbook dla awarii dostawcy modelu, spadku hit-rate, wzrostu kosztu i rollbacku wersji promptu lub indeksu.

---

## 2a. Z drugiego ogłoszenia (2026-11-26)

Drugie ogłoszenie powtarza większość punktów z sekcji 2: RAG hybrydowy, guardrails i HITL, ewaluacje i monitoring, koszty i latencja. Konteneryzację plan już ma (zadanie 10.9: `Dockerfile` i job `docker` w CI). Nowe są cztery rzeczy.

### 2a.1. MCP (Model Context Protocol)

- Ogłoszenie: „komunikacja pomiędzy agentami i systemami, w tym z wykorzystaniem MCP”.
- Teraz: brak w planie.
- Do zrobienia:
  - klient MCP: narzędzia agenta ładowane z serwera MCP (`@langchain/mcp-adapters`), z listą dozwolonych narzędzi;
  - serwer MCP: wystawienie wybranych narzędzi szablonu (np. `get_ticket`, wyszukiwanie w bazie wiedzy) dla innych agentów;
  - narzędzia z MCP podlegają temu samemu stosowi middleware: HITL, limity, redakcja PII;
  - wyniki narzędzi MCP traktowane jako niezaufane dane (punkt 2.4);
  - test kontraktowy z fałszywym serwerem MCP.

### 2a.2. Współpraca wielu agentów

- Ogłoszenie: „agenci korzystający z narzędzi, współpracujący ze sobą i realizujący wieloetapowe procesy”.
- Teraz: jeden agent obsługi klienta i osobny graf triage. Agenci nie przekazują sobie pracy.
- Do zrobienia:
  - wzorzec supervisor albo handoff: agent triage przekazuje sprawę agentowi zwrotów lub agentowi bazy wiedzy;
  - wspólny stan i jawny kontrakt przekazania (schemat Zod);
  - eval trajektorii: czy sprawa trafiła do właściwego agenta;
  - ADR: kiedy wielu agentów, a kiedy wystarczy jeden agent z narzędziami.

### 2a.3. Optymalizacja kontekstu

- Ogłoszenie: „optymalizacja … kosztów inferencji oraz wykorzystania kontekstu modeli”.
- Teraz: `trimMessagesMiddleware` i `summarizationMiddleware`.
- Do zrobienia:
  - metryka zużycia kontekstu: tokeny wejścia na wywołanie, udział historii, kontekstu RAG i promptu systemowego;
  - prompt caching u dostawcy: stała część promptu na początku, zmienna na końcu;
  - limit tokenów kontekstu RAG zamiast samej liczby fragmentów;
  - eval: jakość i koszt przed i po zmianie.

### 2a.4. Automatyzacja wdrożeń (CD)

- Ogłoszenie: „rozwój procesów CI/CD, konteneryzacji i automatyzacji wdrożeń”.
- Teraz: CI buduje obraz, ale go nie publikuje i nie wdraża.
- Do zrobienia:
  - publikacja obrazu do rejestru z tagiem commita;
  - wdrożenie na środowisko testowe po merge, migracje jako osobny krok;
  - smoke test po wdrożeniu (`/v1/health` i jedno pytanie do agenta);
  - powiązanie z canary i rollbackiem z punktu 2.8.

---

## 2b. Pomysły z repozytorium `Hendrixer/agents-v2` (2026-11-26)

Źródło: https://github.com/Hendrixer/agents-v2, repo do kursu „AI Agents Fundamentals, v2” (Frontend Masters). Stos: Vercel AI SDK, Laminar, Ink. Bez LangChain. Pętla agenta napisana ręcznie.

Plan już ma z tego repo: zakazane narzędzia w evalu (`forbidden_tools`, zadanie 10.8), kolejność narzędzi jako podciąg (`tool_trajectory`), zatwierdzanie narzędzi przez człowieka, streszczanie historii. Poniżej rzeczy, których plan nie ma.

### 2b.1. Jednoturowy eval wyboru narzędzi

- W repo: `evals/executors.ts`, `singleTurnExecutor`. Jedno wywołanie modelu z `stopWhen: stepCountIs(1)`. Narzędzia nie są wykonywane, sprawdzany jest tylko wybór.
- Zysk: eval jest tani i szybki, nie potrzebuje bazy ani rdzenia. Można go uruchamiać przy każdej zmianie promptu lub opisu narzędzia.
- Do zrobienia:
  - `evals/tool-selection.eval.ts`: model z `bindTools(tools)`, jedno `invoke`, odczyt `tool_calls`;
  - osobny dataset `evals/datasets/tool-selection.jsonl`;
  - kategorie przykładów:
    - `golden`: musi wybrać `expectedTools`, wynik 0 albo 1;
    - `secondary`: wynik F1 z precyzji i czułości wyboru;
    - `negative`: nie może wybrać żadnego narzędzia z `forbiddenTools`.
  - osobny próg w `thresholds.ts` dla każdej kategorii.

### 2b.2. Eval od środka rozmowy

- W repo: `MultiTurnEvalData.messages`. Przykład zaczyna się od gotowej historii rozmowy, nie od pierwszego pytania.
- Zysk: testuje zachowanie w dalszych turach. Przykłady: „a teraz zwróć za to zamówienie” po wcześniejszym pytaniu o zamówienie, zmiana zdania przez klienta, odwołanie do wcześniejszej odpowiedzi.
- Do zrobienia: pole `inputs.messages` w JSONL jako alternatywa dla `inputs.message`. Target wczytuje historię do checkpointu albo podaje ją jako wejście agenta.

### 2b.3. Narzędzia z odpowiedziami zapisanymi w datasecie

- W repo: `evals/utils.ts`, `buildMockedTools`. Każdy przykład w datasecie definiuje narzędzia i stałą odpowiedź `mockReturn`.
- Zysk: eval zachowania agenta bez bazy i bez danych testowych. Wynik zależy tylko od modelu i promptu. Łatwo dopisać przypadek brzegowy: błąd narzędzia, pusty wynik, wynik z wstrzykniętą instrukcją (punkt 2.4).
- Do zrobienia: pole `toolResponses` w przykładzie i fałszywe adaptery portów, które je zwracają. Ewaluacje na prawdziwym rdzeniu z bazą zostają jako drugi poziom.

### 2b.4. Częściowy wynik kolejności narzędzi

- W repo: `toolOrderCorrect` zwraca ułamek oczekiwanych narzędzi znalezionych w kolejności, a nie 0 albo 1.
- Zysk: widać, że agent wykonał np. 2 z 3 kroków. Wynik binarny tego nie pokazuje.
- Do zrobienia: zostawić binarne `tool_trajectory` jako bramkę i dodać `tool_trajectory_partial` jako metrykę diagnostyczną bez progu.

### 2b.5. Wskaźnik zużycia okna kontekstu

- W repo: `src/agent/context/`. Rejestr limitów modeli (`modelLimits.ts`), próg 80%, procent zużycia wysyłany do UI (`TokenUsage.tsx`). Streszczanie uruchamia się dopiero po przekroczeniu progu.
- Zysk: zużycie kontekstu jest widoczne na bieżąco, a nie dopiero w trace.
- Do zrobienia:
  - zużycie tokenów z `usage_metadata`, nie z szacunku `length / 3.75` jak w repo;
  - zdarzenie SSE `usage` z tokenami wejścia i wyjścia oraz procentem okna;
  - ta sama wartość jako metryka z punktu 2a.3;
  - próg `summarizationMiddleware` z konfiguracji, w procentach okna modelu.

### 2b.6. OpenSpec: propozycja zmiany przed kodem

- W repo: `openspec/` i komendy `.claude/commands/openspec/` (`proposal`, `apply`, `archive`). Każda zmiana zaczyna się od krótkiej propozycji, potem implementacja, potem archiwizacja.
- Zysk: pokrywa „tryb doc-first (krótkie design docs)” z ogłoszenia. Uzupełnia ADR-y o zwykłe zmiany funkcji.
- Do zrobienia: szablon krótkiego design doca w `docs/changes/` (problem, zakres, czego nie robimy, metryka sukcesu, trade-offy). Opcjonalnie OpenSpec zamiast własnego szablonu.

### Czego nie przenosić

- Ręcznej pętli agenta: `createAgent` i middleware robią to samo z checkpointerem i HITL.
- Szacowania tokenów przez liczbę znaków.
- Sędziego LLM ze skalą 1–10 bez rubryki: plan ma `groundedness` jako wynik tak/nie z uzasadnieniem.
- Narzędzia powłoki bez sandboxa (`shell.ts`).
- Stałej odpowiedzi „I apologize…” przy błędzie strumienia: plan wysyła zdarzenie `error` (Review Focus, punkt 4).

---

## 3. Opcjonalne („Jeszcze lepiej jak”)

- Druga baza wektorowa (Qdrant albo Pinecone) za istniejącym portem `VectorIndex`, z testem kontraktowym.
- Model lokalny jako model zapasowy albo do evali.
- Fine-tuning (LoRA): poza zakresem szablonu, ale warto opisać w ADR, kiedy byłby uzasadniony zamiast promptu lub RAG.
- Produkt dwujęzyczny PL/EN: dataset evali w obu językach.

---

## 4. Status po aktualizacji planu (2026-11-27)

Punkty z tego dokumentu trafiły do etapu 11 w `docs/PLAN-IMPLEMENTACJI.md`, do `docs/REJECTED.md` (numery `R…`) albo do `docs/TO-BE-DISCUSSED.md` (numery `T…`).

| Punkt | Gdzie |
|---|---|
| 2.1 BM25 + dense | Zadanie 11.6: wyszukiwanie pełnotekstowe Postgres jako drugi ranking w RRF, ADR 0005. Prawdziwe BM25: T1. |
| 2.2 Reranker | Zadanie 11.9: rerank LLM z fallbackiem za flagą, ADR 0006. Cross-encoder: T2. |
| 2.3 Metryki, dashboard, alerty | Zadania 11.3 i 11.20. |
| 2.4 Prompt injection | Zadanie 11.8 (dokumenty jako dane, canary, przypadki w evalach) i 11.15 (zatwierdzenie zwrotu po wyniku MCP). Zaufanie do bazy wiedzy i tematu ticketu: T3. |
| 2.5 Budżet kosztów i tokenów | Zadanie 11.11. |
| 2.6 Circuit breaker i cache | Circuit breaker: zadanie 11.10. Cache odpowiedzi i embeddingów: R4, R5. Bufor promptu u dostawcy: zadanie 11.12. |
| 2.7 Wersjonowanie | Zadania 11.4 (indeks) i 11.5 (prompty, model, dataset). Prompty w LangSmith: T14. Automatyczna przebudowa indeksu: T15. |
| 2.8 Flagi, canary, rollback | Flagi rolloutu: zadania 11.6 i 11.9. Procedury wycofania: zadanie 11.20 (runbook). Canary i blue-green w infrastrukturze: T5. |
| 2.9 Eksperymenty online i feedback | Zadanie 11.16. Metryka produktowa: T6. Ocena online: T8. |
| 2.10 Retencja i GDPR | Zadanie 11.17. Audyt i prawo do usunięcia: T7. |
| 2.11 Runbook | Zadanie 11.20. |
| 2a.1 MCP | Zadania 11.14 (serwer stdio) i 11.15 (klient HTTP). Serwer przez HTTP: T13. Klient stdio i narzędzia z efektem ubocznym: R25, R26. |
| 2a.2 Współpraca wielu agentów | Zadanie 11.13: subagent badawczy jako narzędzie, ADR 0007. Supervisor i handoff: R24. |
| 2a.3 Optymalizacja kontekstu | Zadanie 11.12. |
| 2a.4 Automatyzacja wdrożeń | Zadanie 11.21 (smoke test kontenera, publikacja obrazu). Wdrożenie na środowisko: T5. |
| 2b.1 Eval wyboru narzędzi | Zadanie 11.18. |
| 2b.2 Eval od środka rozmowy | Zadanie 11.19. |
| 2b.3 Odpowiedzi narzędzi w datasecie | Zadanie 11.19 (`withScriptedResponses`). |
| 2b.4 Częściowa kolejność narzędzi | Zadanie 11.19 (`tool_trajectory_partial`). |
| 2b.5 Zużycie okna kontekstu | Zadanie 11.12: zużycie względem budżetu `trimMaxTokens`. Procent okna modelu: R8. |
| 2b.6 OpenSpec | T12. |
| 2b, „czego nie przenosić” | R9–R13. |
| 3. Druga baza wektorowa | R3. |
| 3. Model lokalny | T11. |
| 3. Fine-tuning | R2. |
| 3. PL/EN | Przykłady po angielsku w zadaniu 11.18. Pełna obsługa dwóch języków: T10. |
| Serwis w Pythonie | R1. |

Przy aktualizacji planu wyszły też dwa błędy w istniejących zadaniach. Naprawiają je pierwsze zadania etapu 11:
- **Zadanie 11.1:** wbudowany limit wywołań modelu z `exitBehavior: "end"` blokował kolejne wiadomości w tej samej rozmowie, a angielski komunikat limitu trafiał do klienta jako odpowiedź.
- **Zadanie 11.2:** dwa wyszukiwania w jednej turze dawały dwa różne fragmenty pod tym samym identyfikatorem `S1`.

Przegląd pozostałych dokumentów w `docs/` dodał zadanie 11.7 (podział Markdown po nagłówkach, `OCENA-I-DOBRE-PRAKTYKI.md`, sekcja 3, p. 18) i canary w prompcie (`OCENA-LANGCHAIN-NAUKA.md`, sekcja 6, p. 8) w zadaniu 11.8.
