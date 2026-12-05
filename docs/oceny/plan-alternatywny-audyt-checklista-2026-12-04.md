---
przedmiot: docs/PLAN-ALTERNATYWNY.md (z zadaniami planu głównego, do których odsyła)
checklista: /home/mariusz/code/agents-ideas/docs/knowledge/audit-checklist.md (687 pytań, sekcje 1–12)
data: 2026-12-04
---

# Audyt planu alternatywnego według checklisty audytu projektu agenta

Ocena `docs/PLAN-ALTERNATYWNY.md` (PA) według checklisty z `agents-ideas` („Tak” = praktyka seniora). Każde z 687 pytań ma jeden wiersz z werdyktem i dowodem. Ocena dotyczy stanu planu po etapie 18, ale tam, gdzie ryzykowna funkcja działa kilka etapów bez zabezpieczenia, werdykt to CZĘŚCIOWO.

## Metoda

- Dowód `PA:<wiersz>` wskazuje wiersz planu alternatywnego. `PA:<wiersz> → X.Y` wskazuje zadanie planu głównego (`docs/plan-implementacji/`), do którego PA odsyła. Treść zadania liczy się jako część planu tylko wtedy, gdy PA do niego odsyła.
- PA nie odsyła do zadań 1.3 (zrobione w repozytorium), 4.3, 5.4, 6.2, 8.3, 10.1, 10.2, 10.3, 10.5–10.8, 11.1 i 11.2. Zadania 11.18, 11.19 i 11.23–11.27 odkłada do „Dalej” (`PA:141-143`).
- Werdykty: `TAK` (plan to robi), `CZĘŚCIOWO` (niepełnie albo za późno), `NIE` (plan tego nie robi), `ODŁOŻONE` (zadanie pominięte, odłożone do „Dalej” albo świadoma decyzja z `TO-BE-DISCUSSED.md`, `REJECTED.md` lub „bez testów”), `N/D` (warunek pytania nie zachodzi).
- Audyt wykonało pięć niezależnych przebiegów, każdy na grupie sekcji. Liczby werdyktów policzono skryptem z tabel. Kluczowe ustalenia (brak odesłań do 4.3, 5.4, 8.3, 10.x, 11.1; zależność 7.4 od `ThreadLease` z 4.3; zależność 11.21 od joba `evals` z 8.3) sprawdzono ręcznie w plikach.
- Pominięte punkty checklisty (sekcja „Pominięte”: postawa, kariera, umiejętności miękkie) nie mają wierszy.

## Wynik

| Sekcja | Pytań | TAK | CZĘŚCIOWO | NIE | ODŁOŻONE | N/D |
|---|---:|---:|---:|---:|---:|---:|
| 1. Nastawienie i produkt | 33 | 8 | 17 | 7 | 1 | 0 |
| 2. Architektura | 103 | 36 | 22 | 21 | 7 | 17 |
| 3. Stan, pamięć i trwałość | 43 | 13 | 16 | 5 | 6 | 3 |
| 4. Narzędzia i działania | 45 | 12 | 24 | 2 | 1 | 6 |
| 5. Human-in-the-loop | 42 | 15 | 11 | 8 | 8 | 0 |
| 6. Odporność i systemy rozproszone | 26 | 7 | 8 | 6 | 4 | 1 |
| 7. Wiedza: RAG i dane | 104 | 18 | 37 | 16 | 10 | 23 |
| 8. Jakość: ewaluacja i testy | 77 | 6 | 29 | 14 | 24 | 4 |
| 9. Bezpieczeństwo | 96 | 32 | 34 | 18 | 8 | 4 |
| 10. Produkcja | 54 | 12 | 28 | 7 | 3 | 4 |
| 11. Koszty | 52 | 3 | 25 | 13 | 6 | 5 |
| 12. Warsztat inżyniera | 12 | 6 | 5 | 0 | 0 | 1 |
| **Razem** | **687** | **168** | **256** | **117** | **78** | **68** |

Bez pytań N/D (619): TAK 27%, CZĘŚCIOWO 41%, NIE 19%, ODŁOŻONE 13%. Najsłabsze sekcje: koszty (3 TAK na 47 pytań, które dotyczą projektu) i ewaluacja (6 TAK na 73). Najmocniejsze: architektura, bezpieczeństwo treści i HITL.

## Werdykt

Plan dobrze nadaje się do nauki w kolejności „najpierw działa, potem lepiej”. Ma porządną architekturę (rdzeń bez frameworka, porty, wymienny dostawca, świadome decyzje w `TO-BE-DISCUSSED.md` i `REJECTED.md`). Ma jednak trzy problemy, które audyt potwierdza w wielu sekcjach niezależnie:

1. **Planu nie da się wykonać tak, jak jest napisany.** PA odsyła do zadań, które zależą od zadań pominiętych. 7.4 i 7.5 (etapy 5 i 8) używają `ThreadLease` z 4.3 oraz `SupportAnswerSchema`, `finalizeSupportAnswer` i walidacji cytowań z 5.4. 11.21 (etap 18) rozbudowuje job `evals` z 8.3. 11.8 (etap 15) używa `forbidden_tools` z 10.8. 11.13 (etap 16) wymaga 10.3, 11.1 i 11.2. 11.5 (etap 13) wymaga `buildSupportRunConfig` z 10.7.
2. **Okno bez zabezpieczeń przy zwrocie pieniędzy.** `request_refund` działa od etapu 8. Uwierzytelnianie (7.2) przychodzi w etapie 10, rola `support:agent` (10.3) nie przychodzi wcale, a reguła „zwrot tylko na polecenie pracownika” (11.15, T3) dopiero w etapie 15. RAG działa od etapu 7, więc w etapach 8–15 dokument albo temat ticketu może zlecić zwrot poniżej limitu (prompt injection). Do etapu 10 zatwierdzić zwrot może każdy.
3. **Brak pomiaru przed zmianą.** Model zmienia się zmienną środowiskową, ale evale nie mają bramki w CI (8.3 pominięte), nie ma porównania modeli ani powtórzeń (11.19, 11.23 w „Dalej”). Koszt w dolarach pojawia się dopiero w etapie 17, choć model działa od etapu 3.

## Poprawki według wagi

Najpierw działania bez uprawnień i podwójne skutki, potem wykonalność planu, potem pomiar i koszty. Numery w nawiasach to pytania z tabel poniżej.

| # | Poprawka | Etap PA | Zadania planu głównego | Pytania |
|---|---|---|---|---|
| 1 | Uwierzytelnianie kluczem API i tożsamość przed pierwszym endpointem rozmowy. Rola `support:agent` w `request_refund`. | 5 (7.2), 8 (10.3) | 7.2, 10.3 | 2.28, 2.34, 3.33, 4.23, 4.30, 5.32, 5.34, 9.19, 9.31 |
| 2 | Reguła „zwrot bez zatwierdzenia tylko na polecenie pracownika” (`humanAuthorizedRefund`, `refundNeedsApproval`) razem z narzędziem zwrotu, nie w etapie 15. | 8 | 11.15 (część), T3 | 2.10, 2.89, 9.1, 9.37, 9.56 |
| 3 | Lease wątku i idempotencja przed zwrotem; „zwrot już wykonany przy ponowieniu” i warunek zwrotu w chwili zapisu. | 5–6 (4.3), 8 (7.3, 11.25) | 4.3, 7.3, 11.25 | 2.54, 3.31, 3.34, 4.43–4.45, 5.19, 5.31, 6.24 |
| 4 | Trwały audyt decyzji o zwrocie z `interruptId`; odrzucony zwrot i zgodność czekających zatwierdzeń. | 8 | 10.2, 11.24 | 3.11, 3.38, 5.29, 5.35, 9.33, 9.94 |
| 5 | Dopisać zadania, od których zależą zadania już wzięte: 5.4 (w uproszczeniu do etapów 4, 7, 8), 10.6 i 11.2 (etap 7), 10.7 (etap 3 albo 10), 10.8 (etap 12). | 3, 4, 7, 8, 12 | 5.4, 10.6, 10.7, 10.8, 11.2 | 1.1, 1.24, 4.21, 7.47, 7.58, 9.22, 9.35, 10.3 |
| 6 | Limity wywołań z 5.3 razem z zerowaniem liczników (11.1) od chwili, gdy działa agent. Bez 11.1 licznik zostaje w checkpoincie i blokuje kolejny bieg (ustalenie 30). | 4 | 5.3 (część), 11.1 | 2.4, 6.1, 6.4, 6.5, 8.36, 11.27, 11.48 |
| 7 | Owijanie fragmentów bazy wiedzy jako danych i budżet kontekstu razem z RAG. | 7 | 11.8 (część), 11.12 (część) | 7.7, 7.51 |
| 8 | Bramka evali w CI i reguła „zmiana `MODEL*` = dwa przebiegi evali i porównanie”. Sędzia z innym modelem niż agent, uzasadnienie przed werdyktem. | 12 | 8.3, 11.27 (część) | 1.10, 1.13, 8.46, 8.49, 8.50, 8.57–8.59, 9.95, 10.27 |
| 9 | Wektor i wersja indeksu: wymiar kolumny `vector(N)` jest jeden, więc nowy model embeddingów o innym wymiarze nie zmieści się jako „nowa wersja obok”. Tabela albo indeks częściowy na wersję; manifest indeksu i `/v1/ready` razem z RAG. Usuwanie chunków plików skasowanych z katalogu (`sourcesDeleted`). | 7, 13 | 3.2, 4.1, 11.4 | 7.2, 7.3, 7.75, 7.76 |
| 10 | Koszt w dolarach (`estimateCostUsd`, tabela cen) od pierwszego wywołania modelu. `UTILITY_MODEL` dla multi-query, klasyfikacji, rerank i subagenta. Licznik braku `usage_metadata`. | 2–3, 17 | 11.3, 11.11 | 11.6, 11.12, 11.13, 11.16 |
| 11 | `statement_timeout` w Postgresie razem z pierwszą bazą; timeout dla OpenRoutera (ustalenie 53). | 6 | 11.27 (część) | 12.11 |
| 12 | Model zagrożeń agenta i narzędzi, klasa ryzyka (AI Act), umowa powierzenia z OpenRouterem jako dodatkowym podmiotem przetwarzającym. | 10 albo `TO-BE-DISCUSSED.md` | nowy punkt T | 9.36, 9.89, 9.92 |
| 13 | Metryki ponowień, fallbacku, błędów narzędzi i aktywnych biegów; alert na odsetek tur z błędem; snapshoty modeli zamiast aliasów. | 17, 2 | 11.3, 11.20 | 10.20, 10.22, 10.23, 10.26, 10.31, 10.42 |
| 14 | Router triage: dataset i metryki per kategoria, opcja „nie wiem”, `rationale` przed etykietą. Pola routingu nie mogą zależeć tylko od tekstu klienta. | 9 | 6.1, 6.2 | 2.59–2.103, 9.58 |

Poprawki 1–4 pokrywają się z propozycjami 1, 2, 4 i 6 z `PLAN-ALTERNATYWNY-OCENA.md`. Nowe w tym audycie: niewykonalność planu przez zależności (5), wymiar wektora na wersję indeksu i usuwanie starych chunków (9), koszt i `UTILITY_MODEL` (10), governance (12) oraz router triage (14).

## Mocne strony

- Architektura: rdzeń bez frameworka, porty i adaptery, Nest tylko w `src/api/`, wymienny dostawca modelu z regułą architektury (`PA:12-14`, `PA:22-39`).
- Kod niezależny od dostawcy: structured output przez `toolStrategy`, tokeny z `usage_metadata` (`PA:33-36`).
- HITL przez `humanInTheLoopMiddleware` z przerwaniem i wznowieniem po `approvals` (`PA:70-74`).
- Retrieval za portami, przyrostowy i idempotentny ingestion; hybryda i rerank za flagami z fallbackiem (`PA:106-111`).
- Świadome decyzje z warunkiem powrotu w `TO-BE-DISCUSSED.md` i `REJECTED.md`; ścisły TypeScript, Biome, przypięte wersje.

## Ograniczenia audytu

- Plan alternatywny ma 143 wiersze i odsyła do planu głównego. Zadania wzięte przez PA oceniono z ich treści w `docs/plan-implementacji/`. Zadań pominiętych nie liczono jako części planu.
- Decyzja „bez testów” (2026-12-03) daje ODŁOŻONE w pytaniach o testy. To świadomy wybór, nie przeoczenie, ale część ryzyk (pgvector z filtrem tenanta przy HNSW, `deleteStale`, rozdzielenie wersji indeksu) nie ma nawet ręcznego sprawdzenia w planie.
- Wnioski z audytu nie zostały jeszcze rozpisane do `docs/plan-implementacji/`, `docs/TO-BE-DISCUSSED.md` i `docs/REJECTED.md`.

# Szczegóły według sekcji

## 1. Nastawienie i produkt

### Nastawienie

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 1.1 | Wyjścia modelu walidowane typami, przepływ jako jawna maszyna stanów z obserwowalnością? | CZĘŚCIOWO | PA:34 (`toolStrategy`), PA:48 (`tool()` z Zod), PA:78 → 6.1 (`StateSchema`), PA:84 → 1.2 | Schemat odpowiedzi końcowej i `validateCitations` są w 5.4, do którego PA nie odsyła. Tracing dopiero w etapie 10, agent działa od etapu 4. |
| 1.2 | Agent łączy się z systemem przez zdefiniowane interfejsy, nie jako czat? | TAK | PA:12 (granice modułów), PA:61 → 4.1, PA:122–123 → 11.14, 11.15; porty w `src/ports/` (CLAUDE.md) | Tickety w pamięci w etapie 4 (PA:48), ale za portem z 2.2. |
| 1.3 | Model wymienny konfiguracją, metryki jakości, kosztu, latencji, niezawodności na produkcji? | CZĘŚCIOWO | PA:24–39 (`MODEL=<dostawca>:<model>`), PA:128 → 11.3, PA:131 → 11.20, PA:130 → 11.16 | Wymienność tak. Jakość na produkcji tylko przez `user_score`; ocena online czeka (T8). Drugi dostawca nie jest sprawdzany (PA:39). |
| 1.4 | Spisana lista scenariuszy awarii z zaprojektowaną reakcją dla każdego? | CZĘŚCIOWO | Review Focus 1–21 (`zasady.md`, etap-10, etap-11:106–140); PA:89–93 (awaria dostawcy), PA:113–117 (atak), PA:92 (rachunek) | Lista istnieje w planie głównym, PA jej nie przywołuje. Część scenariuszy (RF 11, 12, 17–21) dotyczy zadań, których PA nie robi. |
| 1.5 | Dokumentacja architektury: stan, uprawnienia, punkty zatwierdzania, odporność, pomiar jakości? | CZĘŚCIOWO | ADR 0001, 0002; PA:72 → ADR 0004; PA:121 → ADR 0007; PA:138 → 11.22 (`AGENTS.md`, `WZORCE-AGENTOWE.md`) | Brak jednego dokumentu architektury. `AGENTS.md` i mapa wzorców dopiero w ostatnim etapie. |
| 1.6 | Każda decyzja modelu ma uzasadnienie, dlaczego nie decyduje kod? | TAK | PA:138 → 11.22: tabela „Kto decyduje o krokach \| Dlaczego ten wzorzec”, zasada „LLM proponuje, kod decyduje” (etap-11:1639, 1649) | Powstaje w etapie 18. |
| 1.7 | Decyzje architektoniczne z oceną skutków: gdzie LLM, co przetrwa awarię, przerwany krok? | CZĘŚCIOWO | ADR 0004 (→ 5.3), ADR 0007 (→ 11.13), R35, 5.1 (idempotencja po `refundId`) | Awaria w połowie zwrotu: 11.25 odłożone (PA:143), 10.2 (ponawianie audytu) poza PA. |
| 1.8 | Złożona technika ma uzasadnienie, że prostsze rozwiązanie nie wystarczyło? | TAK | ADR 0007 (→ 11.13), R2 (fine-tuning), R24, R31, R47, R9; mapa wzorców → 11.22 | — |
| 1.9 | Komponent agenta ma właściciela produkcji (dyżur, runbook, utrzymanie)? | CZĘŚCIOWO | PA:131 → 11.20 (`docs/RUNBOOK.md`) | Runbook jest. Właściciela i dyżuru nie ma (szukano: „dyżur”, „on-call”, „właściciel” w `docs/`). |
| 1.10 | Wymagania mają mierzalne kryteria, dane i procedurę przy niespełnieniu? | CZĘŚCIOWO | PA:97 → 8.1 (`THRESHOLDS`), PA:131 → 11.20 (alerty z `runbook_url`) | Progi evali bez bramki CI (8.3 poza PA). Kryteria etapów PA to ręczne „Sprawdzenie”. |
| 1.11 | Przegląd metryk kończy się zapisaną decyzją, nie samymi liczbami? | CZĘŚCIOWO | 11.20: runbook „możliwe decyzje” per alert; T6, T16 („po 2 tygodniach progi z danych”) | Brak procesu cyklicznego przeglądu z zapisem decyzji. |
| 1.12 | Poprawki promptu wynikają z analizy trace'a i właściwej warstwy? | CZĘŚCIOWO | PA:102 → 11.5 (rejestr wersji); 11.12 (porównanie evali przed i po zmianie budżetu); T20 | Brak reguły „zmiana promptu tylko po analizie trace'a i evalu”. |
| 1.13 | Jakość wyszukiwania i odpowiedzi mierzona w CI? | ODŁOŻONE | PA:97–98 (evale ręcznie); 8.3 poza PA; PA:143 | 11.21 (PA:137) zakłada job `evals` z 8.3, którego PA nie robi. Niespójność. |

### Produkt i zakres

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 1.14 | Przed agentem/RAG sprawdzono prompt, regułę, regex i zapisano wynik? | NIE | PA:41–44 (sam model przed agentem) | Etap 3 to krok techniczny, nie próba z zapisanym wynikiem. |
| 1.15 | Spisany zakres: pierwsza wersja, później, odrzucone z powodem? | TAK | PA:16–139 (etapy), PA:141–143 („Dalej”), `REJECTED.md` (kolumny „Dlaczego nie”, „Kiedy wrócić”) | — |
| 1.16 | Pierwsza wersja mała i zmierzono, że użytkownicy z niej korzystają? | NIE | PA:10, PA:16–50 (mały start) | Mały start tak. Pomiaru użycia brak; projekt-szablon bez użytkowników. |
| 1.17 | Metryki sukcesu: zaoszczędzony czas, odsetek przyjętych sugestii? | CZĘŚCIOWO | T6 (odsetek bez eskalacji, zwroty bez edycji); PA:131 → 11.20 (panel `agent_answers_total`) | Czas obsługi odłożony do systemu ticketów (T6, „Wrócić, gdy”). |
| 1.18 | Po wdrożeniu telemetria lub eksperyment online potwierdza obiecany efekt? | CZĘŚCIOWO | PA:130 → 11.16 (feedback, porównanie wariantów); PA:109–110 (flagi rolloutu) | Ocena online czeka (T8). Wartość docelowa metryki nie ustalona (T6). |
| 1.19 | Nagrania sesji i feedback użytkowników powiązane z trace'ami? | CZĘŚCIOWO | PA:130 → 11.16 (`runId`, `feedbackToken`, `createFeedback` w LangSmith) | Feedback powiązany. Nagrań sesji brak, bo brak frontendu. |
| 1.20 | Kompromisy jakość–latencja–koszt i automatyzacja–kontrola spisane z liczbami? | CZĘŚCIOWO | ADR 0007 (2–4 wywołania), R20, R33; próg HITL 100 zł (8.2); PA:92 → 11.11 (`RUN_TOKEN_BUDGET`) | Liczby rozproszone, bez zestawienia trade-offów. |
| 1.21 | W domenie odpowiedzialności wynik pokazuje źródła i wymaga zatwierdzenia? | TAK | PA:67–68 (cytowania), PA:70–74 → 5.3, 7.5 (HITL), PA:78 → 6.1 (eskalacja z `interrupt`, szkic zamiast wysyłki) | Zwrot poniżej progu idzie bez zatwierdzenia do etapu 15 (PA:116). |
| 1.22 | Kontrakt dla zespołu dopiero po teście prostego prototypu z użytkownikiem? | NIE | — | Brak testów z użytkownikiem. |
| 1.23 | Interfejs dla eksperta, oceny trafiają do złotego zbioru? | CZĘŚCIOWO | PA:130 → 11.16 (`user_score` 0/1) | Ocena nie zasila datasetu (`evals/datasets/support-qa.jsonl`, 8.2). |
| 1.24 | Wyjście ma wersjonowany kontrakt: pola, enumy, kody błędów, częściowy sukces? | CZĘŚCIOWO | PA:54 → 7.4 (`SseEvent`, `approval_required`), PA:21 → 0.3 (`AppErrorCode`), prefiks `/v1/` | `FinalAnswer` z `warnings` i `needsHuman` definiuje 5.4, którego PA nie przywołuje. |

### Ekonomia produktu

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 1.25 | Oszacowano koszt na sprawę względem wartości i obsługi ręcznej, próg opłacalności? | NIE | szukano: „koszt na sprawę”, „unit economics”, „wolumen” | Alert `CostPerTurnHigh` (11.20) mierzy koszt po fakcie, nie szacuje opłacalności. |
| 1.26 | Prognoza zapotrzebowania na API, RAM, storage, przepustowość? | NIE | szukano: „capacity”, „przepustowo” | — |
| 1.27 | Dla głównych komponentów decyzja: gotowe, zarządzane czy własne, z uzasadnieniem? | TAK | R3 (baza wektorowa), R7 (dashboard), R29 (platforma evali), R35 (silnik workflow), T5 (hosting), T14 (prompty) | — |
| 1.28 | Każdy dodany agent lub krok ma pomiar wpływu na wynik? | CZĘŚCIOWO | PA:109–110 → 11.6, 11.9 (flagi i pomiar); ADR 0007 (pomiar przez 11.18) | 11.18 odłożone (PA:143), więc subagent z etapu 16 nie ma pomiaru. |

### UX agenta

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 1.29 | Interfejs pokazuje etap, tokeny tylko z węzła odpowiedzi? | TAK | PA:54 → 7.4 (`token` tylko z `model_request`, `progress`, `tool_call`, `ToolMessage` pomijane) | — |
| 1.30 | Zdefiniowano warunki odpowiedzi „za mało danych” zamiast zgadywania? | CZĘŚCIOWO | PA:67 → 5.2 (`NO_RELEVANT_CONTEXT`); 5.3 (prompt: `needsHuman` przy braku kontekstu) | Wymuszenie w kodzie (10.6) i `finalizeSupportAnswer` (5.4) poza PA. Decyzja należy do modelu. |
| 1.31 | Agent dopytuje o brakujące dane, gdy brak zmienia wynik? | NIE | — | Brak zasady w prompcie i w kodzie. |
| 1.32 | Operacje odwracalne mają ścieżkę cofnięcia lub kompensacji? | NIE | — | Brak cofnięcia zwrotu i eskalacji. R40 dotyczy tylko nieznanego wyniku. |
| 1.33 | Przy błędzie czytelny komunikat i bezpieczna kontynuacja zamiast tracebacku? | TAK | PA:21 → 0.3 (`AppExceptionFilter`), PA:54 → 7.4 (zdarzenie `error` z kodem), `GUARDRAIL_TEXTS` (5.3) | — |

## 2. Architektura

### Wzorce

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 2.1 | Kroki deterministyczne w kodzie, model tylko tam, gdzie brak reguły? | TAK | PA:48 → 2.1 (`evaluateRefund`, kwoty w groszach); 5.3 (`when` deterministyczne); 6.1 (`routeAfterClassify` w kodzie) | — |
| 2.2 | Użycie LLM lub wielu agentów ma zapisane uzasadnienie? | TAK | ADR 0007 (→ 11.13), R24, R31, R32; 11.22 (mapa wzorców) | — |
| 2.3 | Wzorzec wynika z problemu, a komplikacja z wyników evali? | CZĘŚCIOWO | PA:109–110 (hybryda, rerank za flagą), T22 (evaluator-optimizer po evalu), T2 | Subagent (PA:121) wchodzi bez evalu wyboru narzędzi (11.18 odłożone). |
| 2.4 | Pętla ReAct: limit iteracji, ograniczone narzędzia, wykrywanie zapętleń? | CZĘŚCIOWO | PA:86 → 5.3 (`modelCallLimit`, `toolCallLimit`), `recursionLimit` (`zasady.md:15`) | Limity dopiero w etapie 10, agent działa od etapu 4. 11.1 poza PA: przy `exitBehavior: "end"` licznik zostaje w checkpoincie i blokuje kolejny bieg (ustalenie 30). Brak wykrywania powtórzeń. |
| 2.5 | Długie zadania: planowanie w stanie, wykonanie tańszym modelem lub kodem? | N/D | R31, R50 | Sprawy obsługi to 2–3 kroki. |
| 2.6 | Refleksja tylko przy obiektywnym sygnale, z kryteriami i limitem? | ODŁOŻONE | R20, T22 (najwyżej 2 rundy, po evalu) | — |
| 2.7 | Outbox, circuit breaker, bulkhead, event sourcing tam, gdzie trzeba? | TAK | PA:91 → 11.10 (circuit breaker), PA:85 → 7.3 (idempotencja); R39 (outbox odrzucony z powodem) | — |
| 2.8 | Agent wykonawczy ma 1–4 narzędzia, orkiestrator bez narzędzi domenowych? | CZĘŚCIOWO | 5.2, PA:121 → 11.13, PA:123 → 11.15; R21 | Agent obsługi ma 5 narzędzi plus MCP i jednocześnie woła subagenta. R21 akceptuje to do 15 narzędzi. |
| 2.9 | Podział agenta dopiero przy nadmiarze narzędzi, najpierw router do subgrafów? | TAK | R21 (próg 15 narzędzi), R24 (dispatcher przy drugim agencie) | — |
| 2.10 | Narzędzia zapisu z zatwierdzeniem w osobnym etapie, odczyty autonomicznie? | CZĘŚCIOWO | PA:72 → 5.3 (HITL), PA:116 → 11.15 | Zwrot poniżej progu idzie bez zatwierdzenia na dowolne polecenie od etapu 8 do 15. |
| 2.11 | Poziom zatwierdzenia według ryzyka, także dla wrażliwych odczytów? | CZĘŚCIOWO | 5.3 (próg kwoty), 11.15 (tura z MCP wymusza HITL) | Brak poziomów dla odczytów; `get_ticket` nie zwraca danych osobowych (5.2). |
| 2.12 | Węzeł przy porażce przekazuje sprawę innej ścieżce, nie błędem? | CZĘŚCIOWO | PA:91 → 11.10 (fallback modelu), 11.13 (`RESEARCH_FAILED`), 6.1 (`not_found` → END) | `classify` po 3 próbach kończy triage błędem zamiast eskalacji. |
| 2.13 | Długie zadania jako runy w tle z postępem i powiadomieniem? | N/D | R39 | Brak długich zadań. |
| 2.14 | Długa operacja zewnętrzna: graf usypiany, wznawiany webhookiem? | N/D | R35, R39 | Brak operacji zewnętrznych. Czekanie na człowieka jest trwałe (PA:61 → 4.1, PA:73 → 7.5). |
| 2.15 | Agenci wyzwalani zdarzeniami deduplikują zdarzenia? | N/D | R39 | Triage uruchamia endpoint (PA:79). |

### Struktura systemu i framework

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 2.16 | Granice węzłów tam, gdzie checkpoint, retry, przerwanie, obserwowalność? | TAK | PA:78 → 6.1 (`classify` z `retryPolicy`, `escalate` z `interrupt`); PA:72 → 5.1 (taski `load_ticket`, `execute_refund`, `audit_refund`) | — |
| 2.17 | Agent, narzędzia, konfiguracja modelu i logika biznesowa w osobnych modułach? | TAK | PA:11–12, CLAUDE.md (struktura) | — |
| 2.18 | Subgrafy z kontraktami typów, granicami, wersjami, testowane niezależnie? | CZĘŚCIOWO | PA:121 → 11.13 (`ResearchFindingsSchema`, prompt `research` v1) | Testy świadomie pominięte (PA:9). |
| 2.19 | Każde narzędzie ma jawny schemat wejścia i wyjścia? | CZĘŚCIOWO | PA:48, 67 → 5.2 (wejście Zod, tabela wyników) | Wyjście to kody tekstowe (`REFUND_EXECUTED remaining=<n>`), nie schemat. |
| 2.20 | Logika biznesowa niezależna od frameworka, węzły jako cienkie adaptery? | TAK | CLAUDE.md (`src/domain/**` bez `langchain`), PA:48 → 2.1 | — |
| 2.21 | Graf z fabryki ze wstrzykiwanymi zależnościami? | TAK | PA:78 → 6.1 (`createTicketTriageGraph(deps)`), ADR 0002 (`createCore`) | — |
| 2.22 | Framework wprowadzony z powodu zapisanej luki prostszego rozwiązania? | TAK | R9, ADR 0001 | — |
| 2.23 | Zespół widzi dokładny prompt i tokeny każdego wywołania? | TAK | PA:84 → 1.2 (LangSmith), PA:129 → 11.12 (`usage`), PA:128 → 11.3 | Dopiero od etapu 10. |
| 2.24 | Poziom abstrakcji dobrany do przepływu? | TAK | R47 (retrieval i ingestion jako funkcje), 5.1 (Functional API), 6.1 (graf), PA:48 (`createAgent`) | — |
| 2.25 | Przepływy bez cykli, HITL i trwałości jako zwykły kod? | TAK | R47 | — |
| 2.26 | Jawny graf dla przewidywalnych procesów, pętla agenta dla rozmowy? | TAK | PA:76–80 (triage), PA:46–50 (czat), 5.1 (zwrot) | — |
| 2.27 | Procesy wielodniowe w silniku workflow, krótsze w grafie z checkpointerem? | TAK | R35 | Czas życia czekającego zatwierdzenia czeka na decyzję (T23). |
| 2.28 | Walidacja argumentów i autoryzacja w aplikacji, nie we frameworku? | CZĘŚCIOWO | PA:48 (Zod), PA:85 → 7.2, PA:72 → 5.3 (`canDecide`) | 10.3 (rola w kodzie narzędzia) poza PA. Etapy 8–9 działają bez uwierzytelniania, więc zatwierdzić zwrot może każdy. |
| 2.29 | Wersje frameworka przypięte, bez przestarzałych API? | TAK | PA:13, PA:18, PA:31; tabela „używaj / nie używaj” (CLAUDE.md) | — |
| 2.30 | Procesy agentowe jako wersjonowany kod w repozytorium? | TAK | T14 (prompty w repozytorium), PA:102 → 11.5 | — |
| 2.31 | Różnice między klientami jako wersjonowana konfiguracja bez forków? | NIE | — | Model, prompt i `RefundPolicy` są wspólne dla wszystkich tenantów. Flagi rolloutu (11.6) dotyczą biegu, nie tenanta. |
| 2.32 | Stan, dane i koszty izolowane per klient? | TAK | `tenantId` w portach i retrieverze (2.2, 3.1), PA:60 → 2.3 (`thread_id`), PA:92 → 11.11 (`usage_daily`) | — |
| 2.33 | Zmiana providera modelu lub bazy bez zmian w logice biznesowej? | TAK | PA:11, PA:28–31, porty (CLAUDE.md), R3 | — |
| 2.34 | Reguły i uprawnienia egzekwowane centralnie w kodzie, niezależnie od promptu? | CZĘŚCIOWO | 2.1 (`evaluateRefund`), 5.3 (`APPROVAL_POLICY`, `canDecide`), PA:116 → 11.15 | 10.3 poza PA. Reguły rozproszone, bez jednego miejsca polityk. |
| 2.35 | Grafy wersjonowane, migracja nazw węzłów, kontrola czekających wątków przed deployem? | ODŁOŻONE | 11.24 („zgodność czekających zatwierdzeń”) odłożone (PA:143) | Migracji nazw węzłów nie ma w żadnym planie. |

### Planowanie i decyzje

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 2.36 | Plan jako obiekt z krokami, zależnościami i kryteriami zakończenia? | N/D | R31, R50 | Agent nie planuje. |
| 2.37 | Executor nie zmienia zakresu zadania bez kontroli? | N/D | R31 | Zakres akcji i tak ogranicza `refundRunLimit: 1` (5.3). |
| 2.38 | Kryteria dekompozycji zaprojektowane, nie zostawione modelowi? | N/D | R31 | Subagent dzieli pytanie sam, z limitem 3 wyszukiwań (11.13). |
| 2.39 | Niezależne kroki planu równolegle, zależne czekają (DAG)? | N/D | R31 | — |
| 2.40 | Plan sprawdzany przed wykonaniem: wykonalność, uprawnienia, koszt? | N/D | R31 | — |
| 2.41 | Przeplanowanie tylko przy porażce, z zachowaniem ukończonych kroków? | N/D | R31 | — |
| 2.42 | Plan rozróżnia cel, podcele, warunki sukcesu, ograniczenia? | N/D | R31, R41 | — |
| 2.43 | Decyzje mają skalibrowane progi akceptacji i eskalację niepewnych? | CZĘŚCIOWO | 6.1 (eskalacja `high`/`urgent`/`refund`), 5.3 (`needsHuman` w prompcie) | Eskalacja według kategorii, nie pewności. Kalibracji brak. 10.6 poza PA. |
| 2.44 | Bieg sprawdzany względem budżetu tokenów, czasu, wywołań? | TAK | PA:92 → 11.11 (`RUN_TOKEN_BUDGET`), PA:86 → 5.3 (limity wywołań), `RUN_TIMEOUT_MS` (7.4) | Budżet biegu, nie planu. |

### Multi-agent

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 2.45 | Każdy kolejny agent ma zapisany powód, nie personę? | TAK | PA:121 → 11.13, ADR 0007 (izolacja kontekstu, tańszy model) | — |
| 2.46 | Zmierzono koszt, latencję i błędy wielu agentów względem jednego? | ODŁOŻONE | ADR 0007 („pomiar: 11.18”), PA:143 | Jest tylko szacunek 2–4 wywołań. |
| 2.47 | Topologia wybrana jawnie z wymagań, z kosztem wzorca? | TAK | ADR 0007, R24, R32, R37 | — |
| 2.48 | Liczba przekazań między agentami minimalna? | TAK | 11.13 (subagent jako narzędzie, jeden skok) | — |
| 2.49 | Supervisor: kontrakty, limity wywołań, obsługa błędów, bez całej historii? | TAK | 11.13 (tylko `question`, `ResearchFindingsSchema`, `runLimit: 4`, `RESEARCH_FAILED`) | 11.13 używa `runLimitResetMiddleware` z 11.1, którego PA nie robi. |
| 2.50 | Wyniki podagentów trafiają dalej bez parafrazy supervisora? | CZĘŚCIOWO | 11.13 (`findings` dosłownie w treści narzędzia, przenumerowane cytowania) | Klient dostaje parafrazę agenta głównego. |
| 2.51 | Hierarchia płytka, wprowadzona dopiero po przekroczeniu budżetu kontekstu? | TAK | 11.13 (jeden poziom), R24 | — |
| 2.52 | Handoff z kontraktem: właściciel, kontekst, limit, wykrywanie cykli? | N/D | R24, R37 | Handoffów nie ma. |
| 2.53 | Podagent ma wąski stan i oddaje tylko zwalidowany wynik? | TAK | 11.13 (osobny `createAgent`, `toolStrategy`, tylko cytowane i znane źródła) | — |
| 2.54 | Równoległość po analizie limitów API, wyścigów i konfliktów stanu? | CZĘŚCIOWO | 3.1 (multi-query), 7.4 (lease) | Lease 4.3 i warunek zwrotu w chwili zapisu (11.25) poza PA. Dwa żądania w jednej rozmowie mogą się wyścigać (RF 1). |
| 2.55 | Każda gałąź dostaje swój fragment, fan-out ograniczony? | N/D | — | Brak gałęzi agentów. Multi-query ma limit 5 zapytań (3.1). |
| 2.56 | Budżet kosztów uwzględnia wszystkie równoległe gałęzie? | CZĘŚCIOWO | PA:92 → 11.11 (`usage_daily` obejmuje subagenta przez `tenantId`) | `RunTokenBudget` liczy tylko wywołania agenta głównego. |
| 2.57 | Dla każdego subagenta zdefiniowano, czy awaria przerywa workflow? | TAK | 11.13 (`RESEARCH_FAILED`, bieg trwa dalej) | — |
| 2.58 | Brak danych jawnie oznaczany w wyniku dla kolejnego agenta? | TAK | 5.2 (`NO_RELEVANT_CONTEXT`, `TICKET_NOT_FOUND`), 11.13 (`RESEARCH_FAILED`) | — |

### Routing i klasyfikacja intencji

Router w projekcie to węzeł `classify` grafu triage (6.1, PA:78) z `routeAfterClassify`. Wybór narzędzia w czacie robi pętla ReAct.

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 2.59 | Taksonomia z klasteryzacji prawdziwych zapytań, z definicjami i przykładami? | NIE | 6.1 (`billing`, `technical`, `refund`, `other`) | Kategorie ustalone z góry. |
| 2.60 | Taksonomia ma właściciela i wersję, zmiany zgodne wstecz? | NIE | — | Wersję ma tylko prompt `triage_classify` (11.5), nie taksonomia. |
| 2.61 | Routing jako kaskada, duży LLM tylko dla niejednoznacznych? | ODŁOŻONE | R17 | Każdy ticket idzie przez LLM. |
| 2.62 | Reguły zastąpione LLM-em dopiero, gdy przestały wystarczać? | NIE | — | Brak próby reguł przed `classify`. |
| 2.63 | Router hierarchiczny przy dziesiątkach intencji? | N/D | — | 4 kategorie. |
| 2.64 | Słowa kluczowe jako frazy czasownik–rzeczownik? | N/D | — | Brak routera słów kluczowych. |
| 2.65 | Priorytety reguł jawne i testowane na realnym rozkładzie? | CZĘŚCIOWO | 6.1 (`routeAfterClassify`: `high`/`urgent` albo `refund` → eskalacja) | Reguła jawna. Brak danych i testów (PA:9). |
| 2.66 | Zamknięta lista wyborów z jawną opcją „nie wiem”? | CZĘŚCIOWO | 6.1 (`z.enum`, domyślnie `other`) | `other` miesza „nie wiem” z „inne” i trafia do `draft_reply`. |
| 2.67 | Model zwraca etykietę, cele trasy deklaruje i egzekwuje graf? | TAK | 6.1 (`routeAfterClassify` zwraca `"draft_reply" \| "escalate"`) | — |
| 2.68 | Klasyfikacja w osobnym węźle, mapowanie etykiety osobną funkcją? | TAK | 6.1 (węzeł `classify`, funkcja `routeAfterClassify`) | — |
| 2.69 | Klasyfikacja raz na wiadomość, współdzielona w pętli? | TAK | 6.1 (jeden `classify` na bieg) | Bez 10.5 drugi bieg na tym samym wątku dziedziczy stare pola (ustalenie 23). |
| 2.70 | Pole uzasadnienia przed polem intencji w schemacie? | NIE | 6.1 (`rationale` po `category` i `priority`) | Kolejność odwrotna. |
| 2.71 | Prompt routera: opis, przykłady, reguły rozstrzygania dla każdej kategorii? | NIE | 6.1 | Treści promptu `classify` plan nie określa. |
| 2.72 | Dynamiczny few-shot według podobieństwa? | NIE | — | — |
| 2.73 | Neutralne nazwy etykiet i testy permutacji kolejności? | NIE | — | — |
| 2.74 | Intencja i parametry jednym wywołaniem z walidacją? | TAK | 6.1 (`TriageClassificationSchema`), 5.2 (argumenty narzędzi w Zod) | — |
| 2.75 | Schemat rozdziela intencję, encje, parametry, kontekst i akcję? | CZĘŚCIOWO | 6.1 (`category`, `priority`, `rationale`) | Encje (`ticketId`) są w stanie, akcję wyznacza kod. Brak osobnych pól. |
| 2.76 | Brak wymaganego parametru uruchamia pytanie doprecyzowujące? | NIE | — | Błąd Zod wraca do modelu jako błąd narzędzia. Brak zasady dopytania. |
| 2.77 | Router świadomie obsługuje wiele intencji w jednym pytaniu? | NIE | 6.1 (jedna kategoria) | — |
| 2.78 | Złożone pytanie dzielone na podzadania, wynik scalany? | CZĘŚCIOWO | PA:121 → 11.13 (prompt subagenta: kilka wyszukiwań dla pytania z kilku części) | Podział robi model, bez kolejności i zależności. |
| 2.79 | Klasy krytyczne sprawdzane najpierw i nadpisują intencje biznesowe? | TAK | 6.1 (`urgent`/`high` i `refund` zawsze eskalują), 5.3 (`InputGuardrail` pierwszy w stosie) | — |
| 2.80 | Router dostaje kontekst rozmowy, niejednoznaczne pytania przepisywane? | ODŁOŻONE | R44 (query rewrite) | Agent widzi historię. Przepisania nie ma. |
| 2.81 | Wiadomość w aktywnym przepływie trafia najpierw do niego? | CZĘŚCIOWO | PA:54 → 7.4 (`APPROVAL_PENDING` przy czekającym zatwierdzeniu) | Nowa wiadomość jest blokowana 409, a nie kierowana do przepływu. |
| 2.82 | Klasa „poza zakresem” z progami, szablonowa odpowiedź bez narzędzi? | NIE | — | `other` w triage pisze szkic z retrievalem. |
| 2.83 | Osobny zbiór testowy dla zapytań spoza zakresu? | ODŁOŻONE | 10.8 poza PA | — |
| 2.84 | Router rozróżnia niską pewność, wieloznaczność, brak informacji, spoza taksonomii? | NIE | — | — |
| 2.85 | Progi pewności na skalibrowanych sygnałach, per kategoria? | NIE | R33, R57 | Brak sygnału pewności. |
| 2.86 | Poniżej progu pytanie z opcjami albo eskalacja, z limitem pytań? | NIE | — | Eskalacja według kategorii, nie pewności. |
| 2.87 | Macierz kosztów pomyłek, wysoki recall dla klas krytycznych? | NIE | — | Asymetria jest tylko w regule eskalacji `refund`. |
| 2.88 | Typy wymuszają obsługę tras, istnieje węzeł awaryjny? | TAK | 6.1 (typ zwrotu `routeAfterClassify`, `category` domyślnie `other`, `not_found` → END) | — |
| 2.89 | Fallback według ryzyka, niepewna intencja finansowa nie uruchamia narzędzia? | TAK | 6.1 (`refund` → eskalacja), PA:116 → 11.15, PA:72 → 5.3 (HITL) | Do etapu 15 zwrot poniżej progu nie wymaga polecenia pracownika. |
| 2.90 | Węzeł docelowy sam sprawdza uprawnienia niezależnie od routera? | CZĘŚCIOWO | 6.1 (`EscalationResumeSchema`), 2.1 (reguły zwrotu w domenie) | Rola w narzędziu zwrotu (10.3) poza PA. |
| 2.91 | Router semantyczny: przykłady, progi, testy kolizji, OOD? | ODŁOŻONE | R17 | — |
| 2.92 | Przy wielu narzędziach tani router do subgrafu z 1–4 narzędziami? | N/D | R21 | Mniej niż 15 narzędzi. |
| 2.93 | Router: mały model, temperatura 0, niski limit tokenów, stały prefiks? | CZĘŚCIOWO | 6.1 (`models.utility`), 11.12 (wspólny początek promptu) | Temperatura 0 odrzucona (R57). Limit tokenów nieokreślony. |
| 2.94 | Zbiór testowy routera z mieszaniem języków, literówkami, terminologią? | NIE | T10 | Brak zbioru dla `classify`. |
| 2.95 | Warunki rozgałęzień nie liczone wielokrotnie, nie blokują streamingu? | TAK | 6.1 (`routeAfterClassify` jako czysta funkcja), 5.3 (`when` deterministyczne przy wznowieniu) | — |
| 2.96 | Logi intencji i pewności, P/R/F1 per intencja, misrouting, eskalacje? | NIE | 11.3 (brak metryki kategorii triage) | Jest tylko `agent_answers_total{needs_human}` dla czatu. |
| 2.97 | Zmiana routera przechodzi bramkę CI z golden setem? | NIE | — | Brak datasetu `classify`. 8.3 poza PA. |
| 2.98 | Decyzja routingu loguje warstwę kaskady i dopasowany sygnał? | CZĘŚCIOWO | 6.1 (`rationale` w stanie, audyt `triage.escalated`), PA:84 (trace) | Brak kaskady, więc brak warstwy. |
| 2.99 | Stan przed routerem w checkpoincie? | TAK | 6.1 (checkpointer), PA:61 → 4.1, PA:138 → 9.1 (Studio) | Time travel (6.2) poza PA. |
| 2.100 | Dane routera z prawdziwego ruchu, z instrukcją i zgodnością oznaczających? | NIE | — | — |
| 2.101 | Przy dużym wolumenie mały wytrenowany klasyfikator? | N/D | — | Brak dużego wolumenu. |
| 2.102 | Monitoring rozkładu intencji, alarm przy wzroście „innych”? | NIE | 11.3, 11.20 | Brak metryki i alertu dla kategorii triage. |
| 2.103 | Pomyłki routera cyklicznie analizowane, poprawki definicji i datasetu? | NIE | — | — |

### Podsumowanie sekcji 1

Werdykty (33 pytania): TAK 8, CZĘŚCIOWO 17, NIE 7, ODŁOŻONE 1, N/D 0.

Najważniejsze luki:
1. **1.13, 1.10: brak bramki jakości w CI.** Ryzyko: regresja promptu, retrievalu albo modelu przechodzi niezauważona, bo evale (PA:97) są ręczne. Do tego 11.21 (PA:137) wymaga joba `evals` z 8.3, którego PA nie robi. Poprawka: dopisz zadanie 8.3 do etapu 12 PA, a 11.21 w etapie 18 oprzyj na nim.
2. **1.1, 1.24, 1.30: kontrakt odpowiedzi końcowej poza planem.** PA nie odsyła do 5.4 (`SupportAnswerSchema`, `finalizeSupportAnswer`, `validateCitations`) ani do 10.6, choć 7.4 (etap 5) i 11.3 (etap 17) z nich korzystają. Ryzyko: wymyślone cytowania i brak `needsHuman` przy braku kontekstu. Poprawka: w etapie 4 albo 7 PA dodaj „zadania 5.4 i 10.6”.
3. **1.25, 1.26: brak ekonomii.** Ryzyko: koszt tury rośnie (subagent, rerank, multi-query) bez progu opłacalności. Poprawka: nowy punkt `T<n>` w `TO-BE-DISCUSSED.md`: koszt na sprawę (wariant pesymistyczny) względem obsługi ręcznej. Etap 17 PA: próg `CostPerTurnHigh` wyprowadzić z tego szacunku.
4. **1.31, 1.32: brak dopytywania i cofania.** Ryzyko: agent zgaduje ticket albo kwotę, a wykonany zwrot nie ma kompensacji. Poprawka: zasada dopytania w `SUPPORT_BASE_PROMPT` (5.3, etap 8 PA). Decyzja o korekcie zwrotu jako `T<n>`.
5. **1.4, 1.9: scenariusze awarii i właściciel są rozproszone.** Poprawka: PA w sekcji „Zasady” odsyła do Review Focus (`zasady.md`, etap 10, etap 11) i oznacza, które RF dotyczą zadań poza PA. Runbook (11.20) dostaje sekcję „Właściciel i eskalacja”.

Mocne strony:
- Zakres jest spisany: etapy, sekcja „Dalej” i `REJECTED.md` z powodem i warunkiem powrotu (1.15, 1.27).
- Kontrola człowieka nad zwrotem i eskalacją oraz cytowania źródeł (1.21).
- Wymienny dostawca modelu w konfiguracji, z kodem niezależnym od dostawcy (PA:24–39).

### Podsumowanie sekcji 2

Werdykty (103 pytania): TAK 36, CZĘŚCIOWO 22, NIE 21, ODŁOŻONE 7, N/D 17.

Najważniejsze luki:
1. **2.28, 2.34, 2.90: autoryzacja za późno i niepełna.** Zwrot z HITL działa od etapu 8, a uwierzytelnianie (7.2) przychodzi w etapie 10. `canDecide` bez tożsamości nie ma ról. Roli `support:agent` w narzędziu (10.3) PA nie ma wcale. Ryzyko: zwrot zatwierdzony lub zlecony przez kogokolwiek. Poprawka: przenieś 7.2 do etapu 8 PA i dopisz 10.3.
2. **2.4: pętla ReAct bez limitów przez etapy 4–9, a potem z błędem liczników.** Limity z 5.3 wchodzą w etapie 10, a 11.1 (zerowanie liczników, `exitBehavior: "error"`) jest poza PA. Ryzyko: pętla narzędzi bez limitu, potem zablokowany wątek po przekroczeniu limitu (ustalenie 30). Poprawka: `modelCallLimit` i `toolCallLimit` w etapie 4 PA, 11.1 w etapie 10. 11.13 (etap 16) i tak wymaga `runLimitResetMiddleware` z 11.1.
3. **2.10, 2.89: automatyczny zwrot bez polecenia pracownika w etapach 8–14.** Ryzyko: prompt injection z bazy wiedzy (etap 7) albo tematu ticketu wywołuje zwrot poniżej progu. Poprawka: regułę „zwrot tylko na polecenie pracownika” z 11.15 przenieś do etapu 8, albo do etapu 15 każdy zwrot wymaga HITL.
4. **2.54: wyścigi.** Lease wątku (4.3) i warunek zwrotu w chwili zapisu (11.25) są poza PA, a 7.4 zakłada `ThreadLease`. Ryzyko: dwa biegi w jednym wątku mieszają checkpoint (RF 1) albo dwa zwroty przekraczają kwotę (RF 20). Poprawka: 4.3 do etapu 6 PA, 11.25 z „Dalej” do etapu 8.
5. **2.59–2.103: router triage bez danych i pomiaru.** Brak datasetu `classify`, metryk per kategoria, opcji „nie wiem” i uzasadnienia przed etykietą (2.66, 2.70, 2.96, 2.97). Poprawka: etap 12 PA dostaje dataset triage z evalem trafności kategorii (rozszerzenie 8.2). W 6.1 `rationale` stoi przed `category`, a enum dostaje `unknown` → eskalacja. Licznik `triage_total{category,outcome}` w 11.3.
6. **2.35, 2.46: zmiany grafu i subagenta bez kontroli.** 11.24 (zgodność czekających zatwierdzeń) i 11.18 (eval wyboru narzędzi) są w „Dalej”. Ryzyko: wdrożenie psuje czekające zatwierdzenie, a subagent nie ma pomiaru opłacalności. Poprawka: 11.24 do etapu 13 PA (wersje), 11.18 do etapu 16.

Mocne strony:
- Deterministyczna logika w kodzie i domena bez frameworka: kwoty, reguły zwrotu, `routeAfterClassify`, `when` w HITL (2.1, 2.20, 2.67).
- Świadome decyzje o wzorcach: subagent jako narzędzie z ADR 0007, odrzucone supervisor, swarm, plan-and-execute i refleksja z warunkami powrotu (2.2, 2.45, 2.47).
- Fabryki z wstrzykiwanymi zależnościami, wymienny dostawca i izolacja tenantów (2.21, 2.32, 2.33).
## 3. Stan, pamięć i trwałość

### Stan

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 3.1 | Typowany schemat stanu walidowany na każdym kroku, jawne reducery? | TAK | PA:78 → 6.1 (`StateSchema`, `ReducedValue` dla `notes`); ustalenie 5 | Agent korzysta ze stanu `createAgent` z wbudowanym reducerem wiadomości. |
| 3.2 | Stan oddziela komunikację od danych domenowych, wejście/wyjście od roboczych? | CZĘŚCIOWO | PA:78 → 6.1 | `TriageState` ma jeden schemat na wejście, wyjście i pola robocze. Brak osobnych `input`/`output` schematów. |
| 3.3 | Plan, flagi, liczniki w osobnych polach; prompt deterministyczny ze stanu? | TAK | PA:78 → 6.1 (`category`, `priority`, `outcome`); PA:86 → 5.3 (`buildSystemPrompt`, liczniki middleware); PA:129 → 11.12 (stały początek promptu) | — |
| 3.4 | Agenci przekazują dane przez typowane pola stanu, nie tekst? | CZĘŚCIOWO | PA:121 → 11.13 (`ResearchFindingsSchema`, artefakt `sources`) | Subagent zwraca strukturę, ale główny agent dostaje ją jako tekst `findings` w `ToolMessage`. |
| 3.5 | Pola z równoległych gałęzi mają przemienne reducery lub węzeł scalający? | N/D | PA:78 → 6.1 | Graf triage jest liniowy. Równoległe wywołania narzędzi scala wbudowany reducer wiadomości. |
| 3.6 | Stan trzyma ID i klucze zamiast dużych treści? | CZĘŚCIOWO | PA:67 → 5.2 (artefakt z `SourceRef`); PA:78 → 6.1 (`ticket` jako mały rzut) | Fragmenty bazy wiedzy zostają w `ToolMessage` w checkpoincie. |
| 3.7 | Polityka retencji starych wątków? | TAK | PA:136 → 11.17 (`purgeExpiredConversations`, `CONVERSATION_RETENTION_DAYS`) | Dopiero etap 18, ale wcześniej nie ma wdrożenia. |
| 3.8 | Stan tylko serializowalny do JSON? | TAK | PA:78 → 6.1 (schemat z prymitywów Zod, zależności przez `deps`) | Brak jawnej zasady w PA; wynika z kształtu schematu. |
| 3.9 | Osobne pola na kandydatów, rerank i źródła odpowiedzi, z ID? | CZĘŚCIOWO | PA:67 → 5.2 (`artifact.sources`); PA:110 → 11.9 | Źródła są w artefakcie z ID i metadanymi. Kandydatów i wyników rerankingu stan nie przechowuje. |
| 3.10 | Pola jednego agenta w prywatnym schemacie podgrafu? | TAK | PA:121 → 11.13 (subagent z własnym stanem, bez checkpointera) | Główny agent nie widzi dokumentów subagenta. |
| 3.11 | Surowe payloady i liczniki retry oddzielone od danych audytowych? | CZĘŚCIOWO | PA:72 → 5.1 (`audit_refund`); PA:86 → 5.3 (liczniki w stanie middleware) | Trwały audyt (10.2) nie jest w PA. Audyt zostaje w logach (`LoggerAuditLog`). |
| 3.12 | Kontekst requestu przez konfigurację runu, nie stan/prompt/globalne? | TAK | PA:48 → 5.2 (`ToolContextSchema.parse(runtime.context)`); zasady.md: konfiguracja wywołań | PA bierze 5.2 „w uproszczeniu” (PA:48). Trzeba pilnować, żeby uproszczenie nie wpisało tenanta w prompt. |
| 3.13 | Granice widoczności stanu i jawne mapowanie rodzic–podgraf? | TAK | PA:121 → 11.13 (wejście `question`, wyjście z przenumerowaniem `S{offset+n}`) | — |
| 3.14 | Pola podgrafów z prywatnymi prefiksami bez kolizji? | N/D | — | Brak podgrafów ze wspólnym stanem (R47). |
| 3.15 | Odzyskiwanie stanu po częściowym ukończeniu równoległych węzłów? | NIE | grep „częściow”, „pending writes” w PA i 5.x–7.x: brak | Agent może wołać narzędzia równolegle (11.15 o tym wspomina). Plan polega na domyślnym zachowaniu LangGraph bez opisu. |

### Kontekst

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 3.16 | Prompt i narzędzia per węzeł tylko z potrzebnych danych? | CZĘŚCIOWO | PA:78 → 6.1 (węzły triage z własnymi promptami); PA:121 → 11.13 | Agent obsługi ma zawsze wszystkie narzędzia (R21 świadomie). |
| 3.17 | Każda informacja w kontekście ma źródło, czas i zaufanie? | CZĘŚCIOWO | PA:115 → 11.8 (dokumenty jako dane); PA:123 → 11.15 (`untrustedToolNames`); PA:67 → 5.2 (ID źródeł) | Brak czasu pozyskania. Zaufanie tylko binarne (MCP vs reszta). |
| 3.18 | Prompty modularne, wersjonowane, z walidacją? | TAK | PA:102 → 11.5 (`PROMPTS`, `prompts.lock.json`, `checkPromptLock`) | Od etapu 13. |
| 3.19 | Budżet tokenów podzielony na instrukcje, dane, historię, narzędzia, odpowiedź? | CZĘŚCIOWO | PA:86 → 5.3 (`trimMaxTokens`); PA:129 → 11.12 (`RETRIEVAL_MAX_CONTEXT_TOKENS`, `estimatedInput`); PA:92 → 11.11 | Brak budżetu na instrukcje i odpowiedź. Podział jest szacunkiem, nie budżetem. |
| 3.20 | Historia przycinana przed każdym wywołaniem, z instrukcją systemową? | TAK | PA:86 → 5.3 (`trimMessagesMiddleware`, `summarizationMiddleware`) | Od etapu 10. Etapy 4–9 bez przycinania. |
| 3.21 | Sprawdzanie, że streszczenie nie gubi potrzebnych informacji? | ODŁOŻONE | PA:143 (11.23 w „Dalej”); T21 | Prompt podsumowania i jego eval czekają. |
| 3.22 | Duże i zużyte wyniki narzędzi poza kontekstem lub streszczone? | CZĘŚCIOWO | PA:129 → 11.12 (`fitToTokenBudget`); PA:123 → 11.15 (limit 4000 znaków); PA:121 → 11.13 | Zużyte wyniki zostają w historii do przycięcia. Od etapu 16–17. |
| 3.23 | Przycinanie nie rozrywa par wywołanie–odpowiedź; odrzucenie ma syntetyczną odpowiedź? | TAK | PA:86 → 5.3 (`startOn: "human"`); ustalenia 49–50 | Odrzucenie i limit dają `ToolMessage` ze `status: "error"`. |

### Pamięć

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 3.24 | Osobne magazyny: checkpointy, workflow, pamięć użytkownika, RAG? | CZĘŚCIOWO | PA:61 → 4.1 (`PostgresSaver`, `PostgresStore`); PA:66 → 4.2 (`kb_chunks`); PA:136 → 11.17 (`DANE-I-RETENCJA.md`) | Osobne tabele i retencje, ale jedna baza i jedna pula bez osobnych uprawnień. |
| 3.25 | Rozróżnienie pamięci semantycznej, epizodycznej, proceduralnej? | N/D | — | PA nie używa pamięci długoterminowej poza preferencjami z 4.1 (narzędzia `save_user_preference` w PA nie ma). |
| 3.26 | Reguły zapisu, odczytu, aktualizacji i usuwania pamięci zgodne z RODO? | ODŁOŻONE | T7 (`erase-user`, okresy czekają na dział prawny); PA:136 → 11.17 | Preferencje bez TTL, usuwane ręcznie. |
| 3.27 | Pomiar konfliktów, duplikatów i skuteczności odczytu pamięci? | NIE | grep „pamięć”, „preferen” w PA: brak pomiaru | Mało istotne przy samych preferencjach. |
| 3.28 | Zapis pamięci w tle, główna ścieżka tylko czyta? | NIE | brak w PA | W planie głównym zapis idzie narzędziem w głównej ścieżce (5.2). |
| 3.29 | Retrieval z bazy produkcyjnej, sesja trzyma tylko odwołania? | CZĘŚCIOWO | PA:66–67 → 4.2, 5.2 | Retrieval z pgvector, ale treść fragmentów zostaje w checkpoincie rozmowy. |
| 3.30 | Pamięć i embeddingi izolowane per tenant? | TAK | PA:66 → 4.2 (`WHERE tenant_id`); PA:60 → 2.3 (`conv:{tenantId}:{userIdHash}:…`); 2.2 (namespace preferencji) | — |

### Checkpointing i wznawianie

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 3.31 | Trwały checkpointer dla wielu workerów, węzły idempotentne? | CZĘŚCIOWO | PA:61–62 → 4.1; PA:72 → 5.1 (`recordRefund` idempotentne po `refundId`) | Lease wątku (4.3) poza PA. Poprawka ponowienia po wykonanym zwrocie (11.25) w „Dalej”. |
| 3.32 | Wznowienie przez stabilne, unikalne ID wątku? | TAK | PA:60 → 2.3 (`threadIds`, `ID_SEGMENT`) | — |
| 3.33 | Każda sesja własny wątek, dostęp autoryzowany? | CZĘŚCIOWO | PA:60 → 2.3; PA:85 → 7.2 | Wątek z `userIdHash` od etapu 6, ale tożsamość z nagłówków dopiero w etapie 10. Etapy 6–9 bez uwierzytelniania. |
| 3.34 | Obsługa nowej wiadomości w trakcie runu? | CZĘŚCIOWO | PA:54 → 7.4 (`THREAD_BUSY` 409) | 7.4 korzysta z `ThreadLease` z 4.3, którego PA nie wymienia. Bez 4.3 dwa biegi mieszają checkpoint. |
| 3.35 | Wykrywanie przerwanych runów, wyzwalacz wznowienia, blokada wątku? | CZĘŚCIOWO | PA:54 → 7.4 (lease z TTL `RUN_TIMEOUT_MS + 30 s`) | Jest blokada z wygaśnięciem. Nie ma wykrywania martwych biegów ani wznowienia. |
| 3.36 | Osobne przestrzenie checkpointów dla wątków i podgrafów? | TAK | PA:60 → 2.3 (prefiksy `conv:`, `triage:`); PA:121 → 11.13 (subagent bez checkpointera) | — |
| 3.37 | Duże checkpointy w storage obiektowym? | NIE | brak w PA | Przy tej skali nieistotne. |
| 3.38 | Wersjonowany schemat stanu, migracja lub odrzucenie starych wątków? | ODŁOŻONE | PA:143 (11.24 w „Dalej”: zgodność czekających zatwierdzeń) | Zmiana schematu `request_refund` po wdrożeniu może zepsuć czekające zatwierdzenia. |
| 3.39 | TTL checkpointów, wiedza długoterminowa osobno z retencją? | CZĘŚCIOWO | PA:136 → 11.17 | Rozmowy mają retencję. Preferencje w `PostgresStore` bez TTL (ustalenie 40 wskazuje opcję `ttl`). |
| 3.40 | Zapisany wybór: pełna historia checkpointów czy ostatni? | NIE | grep „historia checkpoint”, „durability” w PA i 4.1: brak | `PostgresSaver` domyślnie trzyma pełną historię; decyzja nie jest opisana. |
| 3.41 | Powrót do checkpointu sprzed złej decyzji i odtworzenie fragmentu? | ODŁOŻONE | 6.2 (time travel) poza PA | — |
| 3.42 | Fork checkpointu do testowania alternatyw? | ODŁOŻONE | 6.2 poza PA | — |
| 3.43 | Replay tylko do diagnozy, efekty uboczne chronione? | ODŁOŻONE | 6.2 poza PA; 11.25 w „Dalej” | Ochrona przez `refundId` jest, ale replay po pełnym zwrocie zwraca błędny status (11.25). |

### Podsumowanie sekcji 3

Werdykty (43): TAK 13, CZĘŚCIOWO 16, NIE 5, ODŁOŻONE 6, N/D 3.

Najważniejsze luki:
1. **3.34, 3.31: brak lease wątku (4.3).** Ryzyko: dwa żądania w tej samej rozmowie mieszają checkpoint, a podwójne kliknięcie daje dwa biegi. Poprawka: w etapie 5 albo 6 PA dopisać zadanie 4.3 (lease i magazyn idempotencji), bo 7.4 i 7.5 już z niego korzystają.
2. **3.33: wątki bez uwierzytelniania w etapach 6–9.** Ryzyko: `thread_id` zależy od tożsamości, której jeszcze nie ma. Poprawka: przenieść 7.2 z etapu 10 do etapu 5 lub 6.
3. **3.38: zgodność czekających zatwierdzeń (11.24).** Ryzyko: deploy ze zmianą schematu `request_refund` psuje wznowienie. Poprawka: z 11.24 wziąć do etapu 8 co najmniej zasadę „tylko pola opcjonalne” i fixturę `request-refund.v1.json`.
4. **3.11: audyt tylko w logach.** Ryzyko: brak trwałego śladu zwrotów i decyzji. Poprawka: dopisać 10.2 (trwały audyt) do etapu 8.
5. **3.26, 3.39: preferencje bez TTL i bez procedury usuwania.** Poprawka: w etapie 18 przy 11.17 dodać `ttl` `PostgresStore` (ustalenie 40) i rozstrzygnąć T7.

Mocne strony:
- Typowany stan `StateSchema` z jawnym reducerem i pułapką `Annotation` opisaną w ustaleniach.
- Trwały checkpointer od etapu 6 z ręcznym sprawdzeniem po restarcie (PA:62) i izolacja tenantów w `thread_id` oraz w zapytaniach pgvector.

## 4. Narzędzia i działania

### Projekt narzędzi

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 4.1 | Częste sekwencje połączone w kompozytowe narzędzie biznesowe? | CZĘŚCIOWO | PA:121 → 11.13 (`research_knowledge_base` łączy kilka wyszukiwań) | Brak równoległego pobierania. Inne narzędzia to pojedyncze funkcje domenowe, nie kopie REST. |
| 4.2 | Wąskie funkcje domenowe zamiast uniwersalnych narzędzi? | TAK | PA:48, 67, 72 (`get_ticket`, `search_knowledge_base`, `request_refund`); R19 (bez text-to-SQL) | — |
| 4.3 | Precyzyjne opisy pól, enumy, mała liczba narzędzi? | CZĘŚCIOWO | PA:48 → 5.2 (regex `T-\d{4,}`, opis `amountMinor` w groszach) | 3–5 narzędzi, enumy w preferencjach. Opisy mają tylko wybrane pola; przykłady wywołań to T20. |
| 4.4 | Wyniki jako projekcja potrzebnych pól, zwarty format? | TAK | PA:48 → 5.2 (`get_ticket` zwraca 6 pól, bez danych osobowych) | PA bierze 5.2 „w uproszczeniu”; projekcję warto zachować. |
| 4.5 | Duże dane między krokami przez referencję w stanie? | CZĘŚCIOWO | PA:67 → 5.2 (artefakt); PA:121 → 11.13 | RAG z natury wkłada treść do kontekstu. Subagent ogranicza to dla pytań złożonych. |
| 4.6 | Przy braku wyników wskazówka dla modelu zamiast pustki? | CZĘŚCIOWO | PA:67 → 5.2 (`NO_RELEVANT_CONTEXT`) | Kod jest, wskazówki „co dalej” nie ma. 10.6 (`needsHuman` przy braku kontekstu) poza PA. |
| 4.7 | Wyjątek narzędzia wraca do modelu jako czytelny błąd? | CZĘŚCIOWO | PA:123 → 11.15 (`MCP_TOOL_ERROR`); PA:121 → 11.13 (`RESEARCH_FAILED`); R51 | Brak wspólnego opakowania; wyjątek z `get_ticket` po wyczerpaniu retry nie ma opisanej ścieżki. |
| 4.8 | Timeout i retry każdego wywołania, błędy przejściowe vs trwałe? | CZĘŚCIOWO | PA:86 → 5.3 (`toolRetryMiddleware` dla dwóch narzędzi); PA:123 → 11.15 (`MCP_TOOL_TIMEOUT_MS`) | Narzędzia wbudowane bez własnego timeoutu, tylko `RUN_TIMEOUT_MS`. Retry od etapu 10. |
| 4.9 | Węzeł dostaje tylko potrzebne narzędzia; dynamiczny podzbiór? | TAK | PA:78 → 6.1 (węzły triage bez narzędzi); PA:121 → 11.13; R21 | Dynamiczny wybór świadomie odrzucony przy 5 narzędziach. |
| 4.10 | Stała kolejność definicji narzędzi między wywołaniami? | TAK | PA:121 → 11.13 (kolejność w `createSupportTools`); PA:129 → 11.12 | — |
| 4.11 | Lista narzędzi wiązana raz przy budowie grafu? | TAK | PA:123 → 11.15 (ładowanie MCP przy starcie, `Core.mcp`) | — |
| 4.12 | Płaski schemat od modelu, obowiązkowe filtry doklejane w kodzie? | TAK | PA:67 → 5.2 (`{ query }`); PA:66 → 4.2 (`tenant_id` z kontekstu w SQL) | — |
| 4.13 | Narzędzia działające równolegle są asynchroniczne? | TAK | PA:48 → 5.2 (`tool()` z funkcjami `async`) | — |

### Kontrakty i kontrola wyjścia

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 4.14 | Udokumentowany kontrakt narzędzia: wejście, wyjście, błędy, skutki uboczne? | CZĘŚCIOWO | PA:48 → 5.2 (tabela kontraktów) | Skutki uboczne nie są osobną kolumną. PA upraszcza 5.2 bez wskazania, co zostaje. |
| 4.15 | Status błędu: brak danych / brak uprawnień / awaria, z flagą retry? | CZĘŚCIOWO | PA:48 → 5.2 (`TICKET_NOT_FOUND`, `REFUND_REJECTED reason=`) | `FORBIDDEN` w narzędziu to 10.3, poza PA. Flagi „warto ponowić” nie ma. |
| 4.16 | Schematy kontraktów wersjonowane i kompatybilne wstecz? | ODŁOŻONE | PA:143 (11.24) | Wersjonowane są prompty (11.5), nie schematy narzędzi. |
| 4.17 | Odpowiedzi zewnętrznych API walidowane, zmiany kontraktu wykrywane? | CZĘŚCIOWO | PA:34 (`toolStrategy`); PA:123 → 11.15 | Wynik MCP jest tylko skracany, bez walidacji schematu. |
| 4.18 | Jeden schemat metadanych dla ingestion, indeksu, retrievera i autoryzacji? | CZĘŚCIOWO | PA:66 → 4.2 (`kb_chunks`), 5.2 (`SourceRef`) | Brak metadanych autoryzacji dokumentów (T4). |
| 4.19 | Struktura wyjścia wymuszona schematem, nie parsowaniem tekstu? | TAK | PA:34 (`toolStrategy`, ustalenie 6); PA:78 → 6.1 (`withStructuredOutput`) | — |
| 4.20 | Modele lokalne: gramatyka wymuszana przy samplowaniu? | N/D | PA:37 (Ollama tylko opcjonalnie) | Brak własnej inferencji. |
| 4.21 | Wyjście modelu do UI/akcji przez twardy kontrakt? | CZĘŚCIOWO | PA:54 → 7.4 (`mapStreamChunk`, `finalizeSupportAnswer`) | `SupportAnswerSchema` i `validateCitations` są w 5.4, którego PA nie wymienia, choć 7.4 ich wymaga. |

### Uprawnienia i sandboxing

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 4.22 | Graf egzekwuje allowlisty narzędzi per stan niezależnie od modelu? | CZĘŚCIOWO | PA:86 → 5.3 (`toolCallLimitMiddleware` dla `request_refund`, `runLimit: 1`); PA:78 → 6.1 (stałe przejścia) | Brak allowlisty per stan w agencie. |
| 4.23 | Backend sprawdza politykę per argumenty, użytkownik, rola, zasób? | CZĘŚCIOWO | PA:72 → 5.1 (`evaluateRefund`); PA:66 → 4.2 (filtr tenanta) | Rola `support:agent` w `request_refund` to 10.3, poza PA. Zwrot działa od etapu 8 bez kontroli roli. |
| 4.24 | Odmowa egzekwowana w węźle wykonania narzędzi, nie w hooku? | CZĘŚCIOWO | PA:72 → 5.3 (`humanInTheLoopMiddleware` w `wrapToolCall`) | HITL blokuje wywołanie. Kontrola uprawnień w kodzie narzędzia (10.3, ograniczenie globalne etapu 10) poza PA. |
| 4.25 | Po wznowieniu i retry autoryzacja oceniana od nowa? | CZĘŚCIOWO | PA:73 → 7.5 (`canDecide` przy decyzji); 5.3 (`when` liczony ponownie) | Rola w narzędziu przy wznowieniu (10.3) poza PA. |
| 4.26 | Minimalny zakres uprawnień per narzędzie? | CZĘŚCIOWO | PA:48 → 5.2 (każde narzędzie dostaje tylko swoje porty) | Wszystkie narzędzia dzielą jedną pulę Postgres i jedno konto bazy. |
| 4.27 | Narzędzia czytające nie mają prawa zapisu? | CZĘŚCIOWO | PA:123 → 11.15 (MCP tylko do odczytu, R26); PA:121 → 11.13 | `get_ticket` dostaje cały `TicketRepository` razem z `recordRefund`. Port do odczytu by to zamknął. |
| 4.28 | Ryzykowne akcje przez zatwierdzenie lub węższy podgraf? | TAK | PA:72 (HITL na `request_refund`) | — |
| 4.29 | Argumenty walidowane poza kształtem: zakresy, własność, stan, limity? | TAK | PA:48 → 2.1 (`evaluateRefund`: status, kwota, max, pozostało); 2.2 (tenant) | PA bierze 2.1 „w uproszczeniu” (PA:48). Reguły domeny nie mogą wypaść. |
| 4.30 | Oprócz rejestru narzędzi osobna kontrola argumentów i praw użytkownika? | CZĘŚCIOWO | PA:72 → 5.3 (`canDecide`), 5.1 (`evaluateRefund`) | Brak 10.3 (prawo użytkownika do zlecenia zwrotu). |
| 4.31 | Tożsamość i tenant z zaufanej warstwy sesji, model ich nie widzi? | CZĘŚCIOWO | PA:48 → 5.2 (`runtime.context`); PA:85 → 7.2 | Zasada działa od etapu 4, ale zaufane źródło tożsamości (guard) dopiero w etapie 10. |
| 4.32 | Osobne sekrety, kontekst i uprawnienia per narzędzie? | NIE | brak w PA | Jeden proces i jedno środowisko. MCP ma nagłówki per serwer (11.15). |
| 4.33 | Runner z własną tożsamością i scope'owanymi, odświeżanymi tokenami? | NIE | brak w PA | Mało istotne: agent woła tylko własną bazę i API modelu. |
| 4.34 | Opisy narzędzi zewnętrznych niezaufane, narzędzia na allowliście? | CZĘŚCIOWO | PA:123 → 11.15 (`MCP_ALLOWED_TOOLS`, `untrustedToolNames`) | Opis narzędzia MCP trafia do modelu bez zmian. Wynik jest niezaufany, opis nie. |
| 4.35 | Kontrola bezpieczeństwa opakowuje węzeł dla wszystkich narzędzi? | TAK | PA:72 → 5.3; PA:123 → 11.15 (HITL `when` obejmuje turę z MCP) | — |
| 4.36 | Kod modelu w izolowanym sandboxie? | N/D | R12, R34 | Agent nie generuje ani nie uruchamia kodu. |
| 4.37 | Narzędzia w osobnych kontenerach z profilami bezpieczeństwa? | N/D | — | Narzędzia to funkcje domenowe w procesie; brak niezaufanego kodu. |
| 4.38 | SQL agenta domyślnie tylko do odczytu? | N/D | R19 | Agent nie ma dostępu do SQL. |
| 4.39 | System plików ograniczony, ochrona przed path traversal? | N/D | R53 | Agent nie pracuje na plikach. |
| 4.40 | Ruch wychodzący narzędzi na allowliście domen, ochrona SSRF? | CZĘŚCIOWO | PA:123 → 11.15 (`url` tylko `https:` albo localhost); R42 | Brak listy dozwolonych hostów dla MCP przez HTTPS. Adres pochodzi z konfiguracji, nie od modelu. |
| 4.41 | Kwoty zasobów per zadanie, użytkownik, worker? | TAK | PA:85 → 10.4 (limit żądań); PA:92 → 11.11 (budżet biegu i dnia tenanta) | Etapy 10–11. Brak kwot per worker (nie ma workerów). |
| 4.42 | Bezpieczeństwo wykonania kodu egzekwowane poza modelem? | N/D | R12, R34 | Brak wykonania kodu. |

### Idempotentność i efekty uboczne

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 4.43 | Narzędzie mutujące z kluczem idempotencji, deduplikacja, rejestr akcji? | CZĘŚCIOWO | PA:72 → 5.1, 5.2 (`refundId = runtime.toolCallId`, `recordRefund` idempotentne) | Ponowienie po pełnym zwrocie zwraca `EXCEEDS_REMAINING` zamiast wyniku (11.25 w „Dalej”). |
| 4.44 | Efekty logowane z ID, pomijane przy powtórzeniu po awarii? | CZĘŚCIOWO | PA:72 → 5.1 | Zwrot się nie powtarza, ale status i audyt przy powtórzeniu są błędne (11.25). Audyt w logach (10.2 poza PA). |
| 4.45 | Zależne narzędzia serializowane, równoległe niezależne? | CZĘŚCIOWO | PA:86 → 5.3 (`refundRunLimit: 1`) | Równoległe zwroty z dwóch rozmów (sekcja krytyczna w 11.25) w „Dalej”. |

### Podsumowanie sekcji 4

Werdykty (45): TAK 12, CZĘŚCIOWO 24, NIE 2, ODŁOŻONE 1, N/D 6.

Najważniejsze luki:
1. **4.23, 4.30: zwrot bez kontroli roli w narzędziu.** Ryzyko: od etapu 8 każdy, kto woła API, zleca zwrot do limitu automatycznego. Poprawka: dodać zadanie 10.3 do etapu 8 PA, a 7.2 przenieść przed etap 8.
2. **4.43–4.45: ponowienie po pełnym zwrocie i równoległe zwroty.** Ryzyko: model mówi „odrzucono” o wykonanym zwrocie; dwie rozmowy przechodzą `evaluateRefund`. Poprawka: przenieść 11.25 z „Dalej” do etapu 8 (zmiana w porcie `TicketRepository` przed Postgresem).
3. **4.21: kontrakt odpowiedzi z 5.4 poza PA.** Ryzyko: SSE z 7.4 nie ma `finalizeSupportAnswer`, `getPendingApprovals` i walidacji cytowań. Poprawka: w etapach 4, 7 i 8 PA dopisać części 5.4 (schemat odpowiedzi w etapie 4, cytowania w 7, zatwierdzenia w 8).
4. **4.27: narzędzie odczytu z prawem zapisu.** Poprawka: w etapie 4 dać `get_ticket` wąski port tylko do odczytu (`findById`).
5. **4.8: timeout narzędzi wbudowanych.** Poprawka: w etapie 10 dodać limit czasu wywołania narzędzia, jak dla MCP w 11.15.

Mocne strony:
- Wąskie narzędzia domenowe z regułami domeny poza modelem (`evaluateRefund`) i tenantem doklejanym w kodzie.
- HITL na poziomie wywołania narzędzia, `request_refund` nigdy nie jest automatycznie ponawiany, a narzędzia MCP są na allowliście i oznaczają turę jako niezaufaną.

## 5. Human-in-the-loop

### Kiedy i co zatwierdzać

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 5.1 | Cykl decyzji z uprawnieniami, terminami, eskalacją i pomiarem? | CZĘŚCIOWO | PA:72–73 → 5.3, 7.5 (`APPROVAL_POLICY`, `canDecide`) | Brak terminów (T23) i pomiaru decyzji. |
| 5.2 | Odczyty automatyczne, przerwania dla akcji mutujących i ryzykownych? | TAK | PA:72 → 5.3 (`interruptOn` tylko dla `request_refund`) | — |
| 5.3 | Potrzeba zatwierdzenia liczona dynamicznie z kwoty i kontekstu? | TAK | PA:72 → 5.3 (`when` z kwotą); PA:116, 123 → 11.15 (tura niezaufana, `humanAuthorizedRefund`) | Pełny predykat od etapu 15–16. |
| 5.4 | Analiza zatwierdzeń bez zmian i odrzuceń do kalibracji? | NIE | grep „approval”, „zatwierdz” w 11.3, 11.16: tylko `agent_turn` z wynikiem `approval_required` | Brak licznika decyzji według typu. |
| 5.5 | Progi: auto, jedna aprobata, podwójna przy wysokim ryzyku? | CZĘŚCIOWO | 2.1 (`autoApproveLimitMinor`, `maxAmountMinor`) przez PA:72 → 5.1 | Dwa poziomy i twardy maks. Brak podwójnej aprobaty. |
| 5.6 | Niekrytyczne decyzje zbierane asynchronicznie przez komunikator lub mail? | NIE | brak w PA | Decyzja tylko przez API. |
| 5.7 | Poziomy autonomii sterowane przez użytkownika? | NIE | brak w PA | — |
| 5.8 | Zatwierdzenie dotyczy konkretnej operacji, nie workflow? | TAK | PA:72 → 5.3 (`interruptMode: "per_call"`, ADR 0004) | — |
| 5.9 | Polityka bezpieczeństwa niezależna od kliknięcia zatwierdzenia? | TAK | PA:72 → 5.1 (`evaluateRefund` przy wykonaniu); 5.3 (`refundRunLimit: 1`) | — |
| 5.10 | Prośba o informację, decyzja biznesowa, zatwierdzenie jako osobne typy? | CZĘŚCIOWO | PA:74 (`approval_required`); PA:79 → 7.6 (`awaiting_input` przy eskalacji) | Dwa typy. Brak typu „prośba o informację”. |
| 5.11 | Pytania doprecyzowujące jako osobny typ przerwania z limitem? | NIE | brak w PA | Model dopytuje zwykłym tekstem. |
| 5.12 | Przerwania do ograniczania iteracji i eskalacji pętli? | NIE | PA:92 → 11.11 (budżet kończy bieg tekstem o konsultancie, bez przerwania) | Eskalacja tylko tekstem. |

### Przerwania i wznowienie

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 5.13 | Przerwania dynamiczne z pełnym payloadem, breakpointy tylko do debugowania? | TAK | PA:72 → 5.3 (`when`, `description`); PA:78 → 6.1 (`interrupt<EscalationRequest>`) | Payload zwrotu to tylko kwota; pakiet decyzji 11.26 w „Dalej”. |
| 5.14 | Kod przed przerwaniem deterministyczny, efekty uboczne po nim? | TAK | PA:78 → 6.1 (audyt po `interrupt`); 5.3 (`when` deterministyczne) | — |
| 5.15 | Najwyżej jedno przerwanie na węzeł, pętla zatwierdzeń jako krawędź? | TAK | PA:72 → 5.3 (`per_call`); PA:78 → 6.1 (zły payload: przerwanie dalej czeka) | — |
| 5.16 | Miejsca przerwań zgodne z granicami transakcji i efektami? | TAK | PA:72 → 5.1 (zwrot w workflow po decyzji) | — |
| 5.17 | Oczekujące decyzje w trwałym checkpointerze, przetrwają restart? | TAK | PA:61–62 → 4.1 (etap 6, przed HITL w etapie 8) | Test trwałości przerwania jest w 5.4, poza PA. Ręczne sprawdzenie PA:74 nie obejmuje restartu. |
| 5.18 | Przerwanie jako jawny status API, powiadomienie, lista oczekujących? | CZĘŚCIOWO | PA:73 → 7.5 (`pendingApprovals` w `GET`); PA:74 (`approval_required`) | Brak powiadomienia i listy oczekujących ze wszystkich rozmów. |
| 5.19 | Wznowienie z kluczem wątek–przerwanie, sprawdzenie czy nadal czeka? | CZĘŚCIOWO | PA:73 → 7.5 (`interruptId`, `NO_PENDING_APPROVAL`); PA:85 → 7.3 | Idempotency-Key dopiero w etapie 10; lease (4.3) poza PA. W etapach 8–9 dwa równoległe `approve` mogą przejść sprawdzenie. |
| 5.20 | Strategia nowych wiadomości przy czekającym przerwaniu? | TAK | PA:54 → 7.4 (`APPROVAL_PENDING` 409) | — |
| 5.21 | Wiele przerwań w turze mapowane po ID, częściowe zatwierdzenia? | TAK | PA:72 → 5.3, ADR 0004 (jedna decyzja na żądanie, `{ [interruptId]: decision }`) | — |
| 5.22 | Stany operacji: przerwana, zatwierdzona, wykonana, niepewna, recovery? | ODŁOŻONE | R40 | Świadomie odrzucone do czasu operatora płatności. |
| 5.23 | Timeout przerwania poza grafem z SLA i akcją domyślną? | ODŁOŻONE | T23 (rekomendacja 7 dni, „przed zadaniem 11.17”) | PA ma 11.17 w etapie 18, ale nie wspomina T23. |
| 5.24 | Monitoring wieku oczekujących przerwań? | ODŁOŻONE | T23 (opcja 3 nie wybrana) | — |
| 5.25 | Sprzątanie przerwanych wątków po TTL resetowanym aktywnością? | TAK | PA:136 → 11.17 (`touch` przy aktywności, `purge`) | Usuwa czekający zwrot bez audytu, dopóki T23 nie wejdzie do planu. |

### Decyzje i edycja

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 5.26 | Zatwierdź, edytuj, odrzuć z komentarzem, odpowiedz zamiast narzędzia? | TAK | PA:73 → 7.5 (`approve`, `edit`, `reject` z `message`) | Brak „odpowiedz zamiast narzędzia”. |
| 5.27 | Dozwolone typy decyzji określone per narzędzie? | TAK | PA:72 → 5.3 (`APPROVAL_POLICY`) | — |
| 5.28 | Edycje człowieka przechodzą tę samą walidację i autoryzację? | TAK | PA:73 → 7.5 (`INVALID_DECISION`, `canDecide`); ustalenie 3 | — |
| 5.29 | Odrzucenie prowadzi do eskalacji lub ścieżki alternatywnej? | ODŁOŻONE | PA:143 (11.24: domyślny komunikat odrzucenia, `TOOL_LIMIT_ANSWER_TEXT`) | Bez 11.24 po odrzuceniu i drugiej próbie pracownik dostaje `FALLBACK_ANSWER_TEXT`. |

### Ważność i bezpieczeństwo zatwierdzeń

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 5.30 | Decyzja z hashem operacji, wersją stanu, terminem; zmiana unieważnia? | ODŁOŻONE | T23, T24 (opcja 1: bez unieważniania) | — |
| 5.31 | Warunki operacji sprawdzane ponownie tuż przed wykonaniem? | CZĘŚCIOWO | PA:72 → 5.1 (`evaluateRefund` po decyzji) | Sprawdzenie przy zapisie w sekcji krytycznej to 11.25 („Dalej”). |
| 5.32 | Backend zapisuje, kto może wznowić, i weryfikuje rolę? | CZĘŚCIOWO | PA:73 → 7.5 (`canDecide`); PA:85 → 7.2 | `canDecide` czyta role z tożsamości, która powstaje dopiero w etapie 10. W etapach 8–9 nie ma kogo sprawdzić. |
| 5.33 | Inicjator nie zatwierdza własnej operacji; quorum powyżej progu? | ODŁOŻONE | ADR 0004 (zatwierdza właściciel rozmowy; inny model poza zakresem) | Świadoma decyzja. |
| 5.34 | Odpowiedź zatwierdzająca uwierzytelniona i weryfikowana przez backend? | CZĘŚCIOWO | PA:85 → 7.2; PA:73 → 7.5 | Prawidłowo od etapu 10. Etapy 8–9 bez uwierzytelniania. |
| 5.35 | Dziennik audytu tylko do dopisywania z wątkiem, przerwaniem, hashem, zatwierdzającym? | CZĘŚCIOWO | PA:73 → 7.5 (`approval.decided` z `toolName`, decyzją, `actorIdHash`) | Audyt tylko w logach (10.2 poza PA). Brak `interruptId` i hasha akcji. |
| 5.36 | Dane dla recenzenta z systemu, skutki ograniczone kontrolami? | CZĘŚCIOWO | PA:72 → 5.3 (`description` z kwoty); 5.1 (`evaluateRefund`) | Opis buduje kwota od modelu. Stan ticketu z systemu to 11.26 („Dalej”). |

### Recenzent i nadzór

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 5.37 | Recenzent widzi akcję w języku biznesowym, diff, źródła, ryzyko? | ODŁOŻONE | PA:143 (11.26 pakiet decyzji) | Dziś tylko „125,00 zł”. |
| 5.38 | Pomiar czasu decyzji, próbki audytu, celowo błędne propozycje? | NIE | brak w PA | — |
| 5.39 | Kolejki recenzentów z priorytetami i batchingiem? | NIE | brak w PA | Przy jednym zespole mało istotne. |

### Pomiar i testy

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 5.40 | Metryki HITL: edycje, czas oczekiwania, wygasłe, obciążenie, koszt? | CZĘŚCIOWO | PA:128 → 11.3 (`agent_turn` z wynikiem `approval_required`) | Brak metryk decyzji i czasu oczekiwania. |
| 5.41 | Edycje i odrzucenia trafiają do datasetu poprawy agenta? | NIE | PA:130 → 11.16 (feedback użytkownika, bez decyzji HITL) | — |
| 5.42 | Automatyczne testy HITL z fałszywym modelem i przypadkami brzegowymi? | ODŁOŻONE | PA:9, PA:143 (bez testów); PA:97 → 8.1 (eval zatwierdzeń) | Eval sprawdza tylko, czy zatwierdzenie wystąpiło. Restart, podwójne wznowienie i timeout nie są sprawdzane nawet ręcznie. |

### Podsumowanie sekcji 5

Werdykty (42): TAK 15, CZĘŚCIOWO 11, NIE 8, ODŁOŻONE 8, N/D 0.

Najważniejsze luki:
1. **5.32, 5.34: HITL bez tożsamości w etapach 8–9.** Ryzyko: `POST …/approvals` działa, zanim istnieje uwierzytelnianie. `canDecide` nie ma ról do sprawdzenia. Poprawka: przenieść 7.2 przed etap 8 (najlepiej do etapu 5, razem z SSE).
2. **5.19: podwójne wznowienie.** Ryzyko: dwa równoległe `approve` przechodzą sprawdzenie `NO_PENDING_APPROVAL`. Poprawka: do etapu 8 dodać 4.3 (lease) i 7.3 (Idempotency-Key) zamiast czekać do etapu 10.
3. **5.23, 5.25: retencja usuwa czekający zwrot bez śladu.** Ryzyko: 11.17 w etapie 18 kasuje rozmowę z czekającym zatwierdzeniem. T23 mówi, że trzeba to rozstrzygnąć przed 11.17. Poprawka: w etapie 18 PA dopisać T23 (`APPROVAL_TTL_HOURS`, audyt `expired`).
4. **5.29: odrzucenie kończy się `FALLBACK_ANSWER_TEXT`.** Poprawka: przenieść 11.24 (domyślny komunikat odrzucenia, `TOOL_CALL_LIMIT`) do etapu 8.
5. **5.35: audyt decyzji tylko w logach.** Poprawka: 10.2 do etapu 8, z `interruptId` w `details`.
6. **5.36, 5.37: recenzent widzi samą kwotę od modelu.** Poprawka: 11.26 z „Dalej” do etapu 15 obok 11.15.

Mocne strony:
- Zatwierdzenie per wywołanie (`per_call`), dynamiczny predykat z kwoty i niezaufanej tury, polityka domeny niezależna od kliknięcia.
- Ochrona przed decyzją dla przerwania, które nie czeka (`NO_PENDING_APPROVAL`), i blokada nowej wiadomości przy czekającym zatwierdzeniu (`APPROVAL_PENDING`).

## 6. Odporność i systemy rozproszone

### Pętle, limity i budżety kroków

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 6.1 | Warunki stopu, licznik iteracji, limit narzędzi na turę, budżet tokenów? | CZĘŚCIOWO | PA:86 → 5.3 (`modelCallLimit`, `toolCallLimit`); PA:92 → 11.11 | Agent działa od etapu 4, limity od etapu 10, budżet tokenów od 11. Poprawka liczników (11.1) poza PA. |
| 6.2 | Jednocześnie limity iteracji, LLM, narzędzi, tokenów, czasu, kosztu? | TAK | PA:86 → 5.3; PA:92 → 11.11; PA:54 → 7.4 (`RUN_TIMEOUT_MS`); zasady.md (`recursionLimit`) | Koszt jako tokeny dzienne tenanta. Komplet dopiero od etapu 11. |
| 6.3 | Wykrywanie powtarzających się trajektorii poniżej limitu kroków? | NIE | grep „pętl”, „powtarz” w PA: brak | — |
| 6.4 | Budżet jako polityka, limit rekurencji wyżej, trafienie to błąd? | CZĘŚCIOWO | PA:86 → 5.3 (`modelRunLimit: 8`); zasady.md (`RECURSION_LIMIT`) | Mapowanie `GraphRecursionError` na `RUN_LIMIT_EXCEEDED` jest w 11.1, poza PA. |
| 6.5 | Po limicie odpowiedź częściowa, zastępcza lub przekazanie człowiekowi? | CZĘŚCIOWO | PA:92 → 11.11 (`runBudgetExceeded`, `needsHuman`) | Bez 11.1 limit `exitBehavior: "end"` oddaje klientowi angielski komunikat i blokuje kolejny bieg w wątku (ustalenia 30–31). Limit narzędzi kończy się `FALLBACK_ANSWER_TEXT` (11.24). |

### Retry, fallback, timeout

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 6.6 | Klasyfikacja błędów z osobną strategią dla każdej klasy? | CZĘŚCIOWO | PA:21 → 0.3 (`AppError`, kody); ustalenie 28 (4xx nieponawialne); PA:91 → 11.10 (`isFailure`) | Klasy są w kodach, ale bez tabeli strategii. |
| 6.7 | Retry tylko przejściowych, backoff, jitter, budżet retry? | TAK | PA:86 → 5.3 (`modelRetryMiddleware`, `backoffFactor: 2`, `maxRetries: 2`); ustalenie 28 (`jitter`, `retryOn`) | Od etapu 10. |
| 6.8 | Timeout mutacji bez klucza idempotencji: sprawdzenie statusu zamiast retry? | N/D | PA:72 → 5.2 (`refundId`); R40 | Jedyna mutacja ma klucz idempotencji. |
| 6.9 | Retry nie powiela efektów i przechodzi te same kontrole? | TAK | PA:86 → 5.3 (`request_refund` nigdy nie jest ponawiany automatycznie) | Wyjątek: ponowienie po awarii (11.25 w „Dalej”). |
| 6.10 | Obsługa błędów na zewnątrz warstwy retry? | TAK | PA:86 → 5.3, ustalenia 1–2 (fallback na zewnątrz retry, `onFailure: "error"`) | — |
| 6.11 | Wielopoziomowe timeouty, w tym end-to-end? | TAK | 1.1 (`MODEL_TIMEOUT_MS` na próbę) przez PA:29; PA:54 → 7.4 (`AbortSignal.timeout(RUN_TIMEOUT_MS)`); PA:123 → 11.15 | OpenRouter bez timeoutu na wywołanie (ustalenie 53); chroni go tylko `RUN_TIMEOUT_MS`. |
| 6.12 | Circuit breaker zatrzymuje ponawianie i przełącza ruch? | TAK | PA:91 → 11.10 | Stan w pamięci procesu; każda instancja ma własny. |
| 6.13 | Łańcuch zapasowych modeli z różną reakcją na przyczynę? | CZĘŚCIOWO | PA:29 (`FALLBACK_MODEL`); PA:86, 91 | Jeden opcjonalny model zapasowy. Ta sama reakcja na przeciążenie i błąd jakości. 10.1 (model zapasowy inny niż główny) poza PA. |
| 6.14 | Odmowa techniczna uruchamia fallback, bezpieczeństwa: bezpieczna odpowiedź? | NIE | grep „odmow”, „refusal” w PA: brak | — |
| 6.15 | Plan degradacji: ścieżka regułowa, alternatywny workflow, konsultant? | CZĘŚCIOWO | PA:93 (`UPSTREAM_UNAVAILABLE`); 5.4 (`FALLBACK_ANSWER_TEXT`, `needsHuman`) | Brak ścieżki regułowej. Klient dostaje błąd. |
| 6.16 | Zamknięcie requestu przerywa run i wywołanie modelu? | TAK | PA:55 → 7.4, ustalenie 13 (`res.on("close")`, `signal`) | — |

### Kolejki, lease'y, reconciliation

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 6.17 | Bezstanowe API ze wspólną bazą stanu i workery w tle? | CZĘŚCIOWO | PA:61 → 4.1; PA:85 → 10.4 (`PgRateLimiter`); PA:92 → 11.11 (`PgUsageLedger`) | Stan w Postgresie, ale tickety w pamięci procesu (PA:48) i obwód per proces. Brak workerów. |
| 6.18 | Długie zadania przez kolejkę, nie przez request HTTP? | ODŁOŻONE | R39 | Biegi trwają do `RUN_TIMEOUT_MS` w żądaniu SSE. |
| 6.19 | Integracje przez zdarzenia zamiast bezpośrednich połączeń? | ODŁOŻONE | R39 | — |
| 6.20 | Pule workerów z limitami, kolejkami i priorytetami? | NIE | brak w PA | Jest tylko pula Postgres `max 10` (4.1). |
| 6.21 | Dead letter queue po wyczerpaniu retry? | NIE | brak w PA | Brak kolejek. |
| 6.22 | Akcje kompensacyjne dla operacji wieloetapowych? | NIE | brak w PA | Zwrot i audyt to dwa kroki. Ponawianie audytu (10.2) poza PA. |
| 6.23 | Outbox z kluczem idempotencji dla efektów ubocznych? | ODŁOŻONE | R39 (transactional outbox), R35 | — |
| 6.24 | Równoległe zmiany rekordu chronione blokadą lub OCC? | CZĘŚCIOWO | PA:54 → 7.4 (lease wątku) | `ThreadLease` z 4.3 poza PA. Sekcja krytyczna zwrotu (11.25) w „Dalej”. |
| 6.25 | Reconciliation rozbieżności między niezależnymi bazami? | NIE | brak w PA | Tickety w pamięci, checkpoint w Postgresie: po restarcie zwroty znikają, a checkpoint je pamięta. |
| 6.26 | Niejednoznaczny status: zapytanie providera, trwały status, reconciliation? | ODŁOŻONE | R40 | — |

### Podsumowanie sekcji 6

Werdykty (26): TAK 7, CZĘŚCIOWO 8, NIE 6, ODŁOŻONE 4, N/D 1.

Najważniejsze luki:
1. **6.1, 6.5: agent bez limitów w etapach 4–9, a potem znany błąd liczników.** Ryzyko: pętla narzędzi kończy się tylko na `recursionLimit`; po etapie 10 limit `exitBehavior: "end"` blokuje wątek i oddaje angielski komunikat. Poprawka: limity z 5.3 razem z 11.1 (`RunLimitReset`, `exitBehavior: "error"`) w etapie 4.
2. **6.24: brak lease i sekcji krytycznej zwrotu.** Poprawka: 4.3 do etapu 5–6, 11.25 do etapu 8.
3. **6.25, 6.17: tickety w pamięci procesu przy trwałym checkpoincie.** Ryzyko: po restarcie zwrot znika z repozytorium, a rozmowa go pamięta; dwie instancje mają różne tickety. Poprawka: w etapie 6 jawnie zapisać to ograniczenie demo albo dodać adapter Postgres `TicketRepository`.
4. **6.14, 6.15: brak obsługi odmowy modelu i ścieżki degradacji.** Poprawka: w etapie 11 dopisać mapowanie odmowy na `needsHuman` i stały tekst przekazania do konsultanta przy `UPSTREAM_UNAVAILABLE`.
5. **6.13: model zapasowy może być tym samym modelem.** Poprawka: dołączyć 10.1 do etapu 11 PA.

Mocne strony:
- Sprawdzona kolejność warstw fallback–circuit breaker–retry, z `onFailure: "error"` i bez ponawiania zwrotu.
- Anulowanie przez `signal` od etapu 5 i timeout całego biegu.

## 7. Wiedza: RAG i dane

### Ingestion i dane

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 7.1 | Ingestion w osobnym workerze z kolejką, retry i statusem w UI? | CZĘŚCIOWO | PA:66 → 4.2 (etap-04:112, CLI `npm run ingest`) | Poza procesem requestów (CLI), ale bez kolejki, retry i statusu. Brak UI. Przy treściach z repo (T15) wystarczy. |
| 7.2 | Hash treści i stabilne ID chunków, pomijanie, podmiana, kasowanie? | CZĘŚCIOWO | PA:66 → 3.2 (etap-03:105, 111-116), 4.2 (`deleteStale`) | Hash, `chunkId = sourceId#hash`, pomijanie i `deleteStale` są. Luka: plik usunięty z katalogu nie jest iterowany, więc jego chunki zostają w indeksie. |
| 7.3 | Usunięcie dokumentu kasuje chunki, embeddingi, cache i indeksy? | CZĘŚCIOWO | PA:103 → 11.4 (`remove` wersji); 11.17 (tabela `kb_chunks`, `index-versions delete`) | Usuwanie tylko całej wersji indeksu. Brak operacji „usuń dokument”. Cache nie ma (R4, R5). |
| 7.4 | Deduplikacja po hashu dokumentu, fingerprincie chunków i semantyce? | CZĘŚCIOWO | PA:66 → 3.2 (etap-03:105 „drop duplicate hashes”) | Tylko duplikaty chunków w jednym źródle. PK `(tenant, source, hash)` dopuszcza ten sam tekst w dwóch plikach. Brak deduplikacji semantycznej. |
| 7.5 | Batche, ograniczona współbieżność, backoff, wznawianie od ostatniego batcha? | CZĘŚCIOWO | PA:66 → 3.2 (algorytm etap-03:111-116) | Wznowienie wynika z pomijania hashy przy ponownym uruchomieniu. Brak jawnych batchy, limitu współbieżności i backoffu poza `maxRetries` klienta. |
| 7.6 | Cache embeddingów po hashu treści? | TAK | PA:66 → 3.2 (krok 3: osadzenie tylko nowych fragmentów), test `textsEmbedded: 0` | Dla zapytań świadomie bez cache (R5). |
| 7.7 | Budżet kontekstu liczony tokenizerem właściwym dla modelu? | CZĘŚCIOWO | PA:129 → 11.12 (`estimateTokens = ceil(len/4)`); R10 | Budżet jest, ale szacunek znakami i dopiero w etapie 17. Od etapu 7 do 17 kontekst RAG ograniczają tylko `topK` i bramka. |
| 7.8 | Osobna ścieżka ingestion dla każdego formatu? | ODŁOŻONE | R43; 3.2 (tylko `*.md`) | Jeden format. R43: wrócić przy pierwszym innym formacie. |
| 7.9 | Normalizacja tekstu (whitespace, Unicode) i czyszczenie artefaktów przed chunkingiem? | NIE | grep `normaliz`, `NFC`, `whitespace` w 3.2 i 11.7: brak | Markdown z repo ma mało artefaktów. Normalizacja NFD jest tylko w fałszywce leksykalnej (11.6). |
| 7.10 | Parser rozpoznaje kolumny, tabele, nagłówki, przypisy? | CZĘŚCIOWO | PA:108 → 11.7 (nagłówki, bloki kodu, etap-11:232-236) | Nagłówki tak. Tabele i przypisy Markdown nie. |
| 7.11 | Wykrywanie skanów bez tekstu, OCR i pomiar jakości? | ODŁOŻONE | R43 | Tylko Markdown, brak skanów. |
| 7.12 | Tabele zachowują nagłówki, a chunk nie przecina wiersza? | NIE | 3.2: `RecursiveCharacterTextSplitter` 800/120; 11.7 nie traktuje tabel | Tabela Markdown dłuższa niż 800 znaków zostanie pocięta w środku. |
| 7.13 | Walidacja kompletności, rozmiaru, formatu, duplikatów i metadanych wejścia? | CZĘŚCIOWO | 3.2 (etap-03:102: `*.md`, ≤ 1 MiB, tytuł); R43 | Rozmiar i format tak. Schemat metadanych i raport odrzuconych plików odłożone (R43). |
| 7.14 | Każdy chunk ma metadane (data, typ, właściciel) do filtrów i dostępu? | CZĘŚCIOWO | 4.1 (kolumny `tenant_id`, `source_id`, `title`, `url`, `created_at`); 11.7 (`section`); T4 | Filtr tylko po tenancie. Typ, właściciel i poziom dostępu odłożone (T4, R15). |
| 7.15 | Lineage: źródło i wersja dokumentu dla każdej odpowiedzi? | CZĘŚCIOWO | 5.2 (`SourceRef` z `sourceId`, `chunkId`); 11.5 (`indexVersion` w metadanych biegu) | Źródło, chunk i wersja indeksu tak. Wersji dokumentu (np. commit treści) brak. |
| 7.16 | Strategia odświeżania danych i alert o przeterminowanym źródle? | ODŁOŻONE | T15 (job po zmianie treści, czeka na T5) | Brak alertu o świeżości. |
| 7.17 | Aktualizacja indeksu z CDC zamiast pełnego przeładowania? | ODŁOŻONE | T15; 3.2 (przyrostowo po hashu) | Ingestion jest przyrostowy, ale wyzwalany ręcznie. Job po zmianie w repo czeka na T5. |
| 7.18 | Historia wersji dokumentów i odtworzenie kontekstu z danego momentu? | NIE | 3.2 `deleteStale` kasuje stare chunki; 11.4 trzyma całe wersje indeksu | Wersje indeksu pozwalają wrócić do poprzedniego indeksu, nie do stanu dokumentu w czasie. Historię treści ma tylko git. |
| 7.19 | Opóźnienie od zmiany w źródle do indeksu jako metryka? | NIE | grep `lag`, `opóźnienie indeks` w 11.3, 11.20: brak | — |

### Chunking

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 7.20 | Strategia segmentacji uzasadniona pomiarem jakości wyszukiwania? | CZĘŚCIOWO | PA:108 → 11.7 krok 4 (evale z `INDEX_VERSION=v2` → kod 0) | Sprawdza, że `v2` przechodzi progi. Nie porównuje `v1` i `v2`. |
| 7.21 | Podział po strukturze zamiast splittera o stałej liczbie znaków? | TAK | PA:108 → 11.7 (sekcje po nagłówkach, potem 800/120) | Dopiero etap 14. Etapy 7–13 działają na `recursive-800-120`. |
| 7.22 | Chunking semantyczny tam, gdzie struktura nie wystarcza? | NIE | brak w 3.2, 11.7 | Przy krótkich plikach Markdown niski priorytet. |
| 7.23 | Indeks zachowuje hierarchię dokument–sekcja–podsekcja–fragment? | CZĘŚCIOWO | 11.7 (`section` = ścieżka `"Termin > Wyjątki"`) | Ścieżka zapisana jako tekst. Brak hierarchii w indeksie. |
| 7.24 | Kontekst (dokument, sekcja, autor) doklejany przed embeddingiem? | TAK | 11.7 (etap-11:239: `${title}\n${section}\n${text}`) | Bez autora i właściciela. |
| 7.25 | Overlap dobrany eksperymentem? | NIE | 3.2 (`120` na sztywno) | — |
| 7.26 | Indeksowanie małych chunków i podawanie sekcji-rodzica? | ODŁOŻONE | R16 | Wrócić, gdy fragmenty okażą się za krótkie. |
| 7.27 | Multi-vector (streszczenie, pytania syntetyczne), jeśli eval pokazał wartość? | ODŁOŻONE | R16 | — |

### Wyszukiwanie

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 7.28 | Więcej niż wektory: filtry, hybryda, rerank, hit rate, uprawnienia, wersje? | CZĘŚCIOWO | PA:103-110 → 11.4, 11.6, 11.9; 4.2 filtr tenanta | Hit rate nie mierzony (R55). Uprawnienia do dokumentów odłożone (T4). Wszystko poza filtrem tenanta dopiero w etapach 13–14. |
| 7.29 | Hybryda BM25 + wektory trafia w kody i nazwy własne? | CZĘŚCIOWO | PA:109 → 11.6 (Postgres FTS, `ts_rank_cd`); T1 | Pełnotekstowe zamiast BM25 (brak IDF), świadomie (T1). Domyślnie 0% ruchu do pomiaru. |
| 7.30 | Fuzja rang (RRF) zamiast sumy surowych score'ów? | TAK | PA:67 → 3.1 (RRF k=60, etap-03:36); 11.6 krok 4 | — |
| 7.31 | Hybryda w silniku bazy lub RRF w aplikacji, bez indeksu w pamięci? | TAK | 11.6 (GIN na `tsv` w Postgresie, RRF w retrieverze) | — |
| 7.32 | Wyszukiwanie, rerank, parsowanie poza procesem requestu? | TAK | 4.2 (SQL w Postgresie); 11.9 (rerank przez API modelu); 4.2 CLI ingest | Brak lokalnych modeli w procesie. |
| 7.33 | Szeroka pula kandydatów porządkowana rerankerem zamiast większego top_k? | TAK | PA:110 → 11.9 (`RERANK_CANDIDATES`, `k = topK * 2`) | Za flagą, domyślnie wyłączony. |
| 7.34 | Deduplikacja fragmentów, najważniejsze na początku i końcu? | CZĘŚCIOWO | 3.1 (RRF scala duplikaty `chunkId`) | Kolejność tylko malejąca. Brak ustawienia na początku i końcu. |
| 7.35 | Pomiar, że reranker poprawia hit rate wart kosztu i latencji? | TAK | PA:110 → 11.9 krok 5 (evale przy 0% i 100%, P95 w ADR 0006) | Mierzy klucze evali, nie hit rate (R55). |
| 7.36 | Reranker warunkowy potwierdzony ewaluacją? | N/D | 11.9 | Reranker włączany flagą rolloutu, nie warunkiem pewności wyniku. |
| 7.37 | top_k zależne od trudności pytania i budżetu, reguła z evalu? | NIE | 4.2 (`RETRIEVAL_TOP_K` stałe) | — |
| 7.38 | Usuwanie prawie identycznych fragmentów (MMR, grupowanie, próg)? | NIE | 3.1 (tylko identyczne `chunkId`) | Ten sam akapit w dwóch plikach wejdzie dwa razy (por. 7.4). |
| 7.39 | Przepisanie pytania na podstawie historii przed retrievalem? | CZĘŚCIOWO | 5.2 (model agenta sam układa argument `query`); R44 | Brak osobnego kroku, świadomie (R44). Model widzi historię, więc zwykle rozwija zaimki. |
| 7.40 | Multi-query z limitem liczby i kontrolą redundancji? | TAK | PA:67 → 3.1 (max 5, `variants: 2`, deduplikacja, fallback do `[query]`) | — |
| 7.41 | Dekompozycja złożonych pytań na podzapytania z zależnościami? | CZĘŚCIOWO | PA:121 → 11.13 (prompt subagenta: „wyszukaj kilka razy”) | Tylko przez prompt, etap 16. Brak jawnej struktury zależności. |
| 7.42 | Ograniczenia z pytania jako walidowany filtr strukturalny przed wyszukiwaniem? | ODŁOŻONE | R15 | Brak metadanych do filtrowania. |
| 7.43 | HyDE potwierdzone ewaluacją w domenie? | N/D | R14 | Plan nie używa HyDE. |
| 7.44 | Pełna ścieżka: encje, czas, uprawnienia, typ, daty, źródło? | CZĘŚCIOWO | 4.2 (filtr tenanta), 5.2 (źródło `S1`) | Tylko tenant i źródło. Reszta zależy od T4 i R15. |
| 7.45 | Rozróżnienie informacji historycznych, aktualnych i archiwalnych? | NIE | brak metadanych dat (4.1, R15) | Polityki zwrotów mogą się zmieniać. Ryzyko nieaktualnej odpowiedzi. |
| 7.46 | Evale z przypadkami „wzmianka to nie fakt”? | NIE | 8.2, 11.8 (przypadki datasetu) | Przypadki spoza bazy są w 10.8, do którego PA nie odsyła. |
| 7.47 | Fallback przy braku wyników, nigdy odpowiedź z wiedzy modelu? | CZĘŚCIOWO | 3.1 (bramka → `no_relevant_context`); 5.2 (`NO_RELEVANT_CONTEXT`) | `needsHuman` przy braku kontekstu jest w 10.6, poza PA. Brak szerszego wyszukiwania. |
| 7.48 | Corrective RAG: ocena trafności, przepisanie, limit prób, „nie znalazłem”? | CZĘŚCIOWO | 3.1 (bramka `minScore`); R18 | Ocena progiem i końcowy brak kontekstu są. Brak przepisania i ponowienia. R18 odrzuca tylko wariant z wyszukiwaniem w sieci. |
| 7.49 | Retrieval, ocena, przepisanie, generacja jako osobne węzły? | ODŁOŻONE | R47 | Retrieval to pipeline funkcji, świadomie. |
| 7.50 | Adaptive RAG: łatwe szybko, trudne do pętli, bez wiedzy bez wyszukiwania? | CZĘŚCIOWO | 5.2/5.3 (agent sam wybiera narzędzie); PA:121 → 11.13 (prompt `support` v3: proste → search, złożone → research) | Routing przez prompt, nie klasyfikator. Etap 16. |
| 7.51 | Liczba wyszukiwań agenta ograniczona w kodzie? | CZĘŚCIOWO | PA:86 → 5.3 (`toolCallLimitMiddleware` runLimit 12); 11.13 (runLimit 3) | Limit wspólny dla wszystkich narzędzi, bez osobnego dla wyszukiwania. RAG działa od etapu 7, limity od etapu 10. |
| 7.52 | Wiedza z poprzednich kroków zawęża kolejne wyszukiwania? | NIE | brak w 3.1, 11.13 | — |
| 7.53 | Graf encji przy pytaniach o relacje? | N/D | — | Baza FAQ obsługi, bez pytań o relacje encji. |
| 7.54 | Multi-hop dla pytań z wielu źródeł? | CZĘŚCIOWO | PA:121 → 11.13 (subagent, do 3 wyszukiwań) | Etap 16. |
| 7.55 | Dane strukturalne przez SQL lub API, nie wektory? | TAK | PA:48 → `get_ticket`; R19 | Dane ticketu z repozytorium przez narzędzie. |
| 7.56 | Router retrieverów przy wielu kolekcjach z fallbackiem? | N/D | — | Jedna kolekcja `kb_chunks`. |
| 7.57 | Learning to rank poza frameworkiem? | N/D | — | Brak rankingu uczonego na kliknięciach. |
| 7.58 | Numerowane chunki, cytowanie ID, sprawdzenie ID w kodzie, przypisy w UI? | CZĘŚCIOWO | PA:67 → 5.2 (`S1`, `artifact.sources`); 8.1 (`citations_valid` w evalach) | Sprawdzenie ID w kodzie (`UNKNOWN_CITATION`) jest w 5.4 i 10.6, do których PA nie odsyła. Brak UI. |
| 7.59 | Udokumentowane: k z evalu, tenant, przepisywanie, rerank, fallback, logi ze score'ami? | CZĘŚCIOWO | 3.1, ADR 0005/0006 (11.6, 11.9) | `k` stałe bez uzasadnienia. Trace loguje `chunkIds` bez score'ów (3.1 `processOutputs`). |
| 7.60 | Ingestion, retrieval, ranking, generacja, ewaluacja, storage jako moduły za interfejsami? | TAK | 3.1 (`VectorIndex`, `Retriever`), 11.6 (`LexicalIndex`), 11.9 (`Reranker`), `evals/` | — |
| 7.61 | Cache unieważniany po zmianie dokumentu, embeddingów, konfiguracji, uprawnień? | N/D | R4, R5 | Brak cache odpowiedzi i wyników. |
| 7.62 | Trace pokazuje: chunk istniał, był kandydatem, przetrwał rerank, trafił do modelu? | CZĘŚCIOWO | 3.1 (`chunkIds` po bramce), 11.9 (`reranked: boolean`) | Brak listy kandydatów przed bramką i przed rerankiem. |

### Bazy wektorowe

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 7.63 | Baza wektorowa sprawdzona jak produkcyjna: plan, skala, awaria, backup, dostęp? | CZĘŚCIOWO | 4.2 (iterative scan), T5 (Cloud SQL) | Brak `EXPLAIN`, testu awarii i odtworzenia. Test integracyjny selektywności wypada przez „bez testów”. |
| 7.64 | Wybór bazy udokumentowany względem wzorca zapytań i kompromisu? | CZĘŚCIOWO | R3 (pgvector zamiast Qdrant/Pinecone) | Jedno zdanie uzasadnienia, bez tabeli kosztu, latencji i rezydencji. |
| 7.65 | Cache, FTS, relacje i oryginały w dobranych magazynach? | TAK | 4.1 (Postgres: relacje, FTS 11.6); oryginały w repo (T15) | Postgres to baza ogólna, nie sama wektorowa. |
| 7.66 | Produkcja na trwałej bazie z backupem, baza w pamięci tylko w testach? | CZĘŚCIOWO | PA:66 (pgvector od etapu 7); T5 | Indeks wektorowy od razu w Postgresie. Backup i replikacja czekają na T5. |
| 7.67 | Jawny indeks ANN pasujący do operatora i potwierdzony planem zapytania? | CZĘŚCIOWO | 4.1 (`hnsw (embedding vector_cosine_ops)`), 4.2 (`<=>`) | Operator pasuje. Planu zapytania nikt nie sprawdza. |
| 7.68 | Parametry ANN strojone pod zmierzony recall@k? | NIE | 4.2 (`ef_search = 100` na sztywno); R55 | — |
| 7.69 | Monitoring degradacji indeksu, partycje, okna przebudowy? | NIE | brak w 11.3, 11.20 | Przy tej skali niski priorytet. |
| 7.70 | Metryka zgodna z modelem, progi skalibrowane, score vs odległość jasne? | CZĘŚCIOWO | 4.2 (`1 - (embedding <=> …)` jako similarity) | Semantyka score'u jasna. `RETRIEVAL_MIN_SCORE` nieskalibrowany, a zmiana dostawcy embeddingów (PA:30) zmienia rozkład podobieństw. |
| 7.71 | Filtrowanie przed/po ANN znane i przetestowane przy różnej selektywności? | CZĘŚCIOWO | 4.2 (`hnsw.iterative_scan = relaxed_order`, test 200/3 w etap-04:118) | Wiedza jest w planie. Test wypada (bez testów); w PA brak ręcznego sprawdzenia. |
| 7.72 | Filtrowane pola jako typowane kolumny z indeksami? | TAK | 4.1, 11.4 (PK `(tenant_id, index_version, source_id, content_hash)`) | — |
| 7.73 | Lekki payload: tekst, metadane, klucz obcy, reszta z tańszego magazynu? | NIE | 4.1 (`content` w `kb_chunks`) | W pgvector to typowy i tani wybór. Niski priorytet. |
| 7.74 | Kwantyzacja poparta evalem recall i rescoringiem? | N/D | — | Brak kwantyzacji. |
| 7.75 | Model, wersja, wymiar i chunking zapisane przy wektorze lub w schemacie? | CZĘŚCIOWO | PA:103 → 11.4 (`kb_index_versions`: model, wymiar, `chunkerId`) | Manifest dopiero w etapie 13; od etapu 7 zmiana `EMBEDDING_MODEL` o tym samym wymiarze miesza wektory. Kolumna `vector(N)` ma jeden wymiar (4.1), więc wersje o innym wymiarze nie zmieszczą się w tej samej tabeli. |
| 7.76 | Przebudowa jako nowa kolekcja, eval, atomowe przełączenie aliasem? | CZĘŚCIOWO | 11.4 (README: ingestion nowej wersji, evale, zmiana `INDEX_VERSION`, restart, wycofanie) | Przełączenie zmienną i restartem, nie aliasem. Nie działa przy zmianie wymiaru (por. 7.75). |
| 7.77 | Jedna pula połączeń z limitem i timeoutami, zamykana przy shutdownie? | CZĘŚCIOWO | PA:61 → 4.1 (`max 10`, `idleTimeoutMillis`, `close()`) | `PostgresStore` ma drugą pulę. `statement_timeout` jest w 11.27, odłożonym (PA:143). |
| 7.78 | Baza przez HTTP w środowisku bez trwałych połączeń TCP? | N/D | T5 (Cloud Run + Cloud SQL) | Środowisko ma TCP. |
| 7.79 | Deterministyczne ID i upsert, retry bez duplikatów? | TAK | 3.2 (`chunkId` z hasha), 4.2 (`ON CONFLICT DO NOTHING`) | — |
| 7.80 | Zapis do bazy głównej i wektorowej w transakcji albo przez outbox? | N/D | 4.1 | Jedna baza Postgres dla wszystkiego. |
| 7.81 | UI pokazuje status indeksowania zgodny ze spójnością bazy? | N/D | — | Brak UI. CLI wypisuje `IngestReport`. |
| 7.82 | Oryginały w storage, baza wektorowa odbudowywalna skryptem? | TAK | 4.2 (`npm run ingest`), T15 (treści w repo) | — |
| 7.83 | Odtworzenie z backupu przetestowane, RTO i RPO zmierzone? | NIE | grep `backup`, `RTO` w planie: brak | T5 wybiera Cloud SQL, ale nie mówi o odtwarzaniu. |
| 7.84 | Migracje z dual-write, backfill, rollback i porównaniem przed/po? | CZĘŚCIOWO | 11.4 (wersje obok siebie, `list()` z liczbą chunków, evale, wycofanie) | Brak porównania liczby dokumentów jako kroku procedury. |
| 7.85 | Testy przy docelowej skali (wektory, współbieżność, restart)? | NIE | decyzja „bez testów” (PA:9) | — |
| 7.86 | Proste operacje przez wrapper, zaawansowane przez natywny klient za interfejsem? | TAK | 4.2 (`PgVectorIndex` na `pg` za portem `VectorIndex`); ADR 0003 | Bez wrappera LangChain, świadomie. |
| 7.87 | Testy semantyki filtrów, score'ów, usuwania i upsertu integracji? | ODŁOŻONE | 4.2, 11.4, 11.6 (testy integracyjne w planie głównym); PA:9 | Bez testów. To ta warstwa, w której ręczny `curl` niczego nie wykryje. |
| 7.88 | Wyszukiwanie za domenowym interfejsem z adapterami przez DI? | TAK | 3.1 (porty), 4.2 (`createCore` z nadpisaniami) | — |
| 7.89 | Fałszywe embeddingi, testy kontraktowe, integracja w kontenerze? | ODŁOŻONE | 3.1 (`CountingEmbeddings`), 4.1 (Testcontainers); PA:9 | Bez testów. |
| 7.90 | Zmiana indeksu, chunkingu lub embeddingów przechodzi pomiar przed wdrożeniem? | CZĘŚCIOWO | 11.4 (README krok 2), 11.7 krok 4, PA:97 → 8.2 | Evale ręczne, bez bramki CI (8.3 poza PA). Brak metryk retrievalu (R55). |

### Multimodalność

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 7.91 | Obrazy przez OCR, kadrowanie, ekstrakcję i walidację? | N/D | — | Brak obrazów. |
| 7.92 | Dokumenty: OCR, układ, tabele, obrazy zamiast samego tekstu? | N/D | R43 | Tylko Markdown. |
| 7.93 | Audio: rozpoznawanie mowy, mówców, intencji, czas rzeczywisty? | N/D | — | Brak audio. |
| 7.94 | Wideo dzielone na klatki i segmenty z selekcją scen? | N/D | — | Brak wideo. |
| 7.95 | Wyszukiwanie obejmuje wiele modalności w jednym indeksie lub routingu? | N/D | — | Jedna modalność. |
| 7.96 | Nagrania i sekwencje zachowują znacznik czasu i kolejność? | N/D | — | Brak nagrań. |

### Fine-tuning a RAG

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 7.97 | Wiedza przez RAG, fine-tuning tylko do stylu i zachowania? | TAK | PA:64-68 (RAG); R2 (bez fine-tuningu) | — |
| 7.98 | Trening poza frameworkiem orkiestracji? | N/D | R2 | Brak treningu. |
| 7.99 | Fine-tuning poparty udokumentowanym niepowodzeniem promptu i RAG? | N/D | R2 („Kiedy wrócić” opisuje ten warunek) | — |
| 7.100 | Model po fine-tuningu: regresja zdolności i wyciek PII? | N/D | R2 | — |
| 7.101 | Zbiór treningowy zanonimizowany i zatwierdzony? | N/D | R2 | — |
| 7.102 | Podstawa prawna użycia danych treningowych? | N/D | R2 | — |
| 7.103 | Zbiór treningowy sprawdzony pod kątem uprzedzeń? | N/D | R2 | — |
| 7.104 | Zbiór treningowy oczyszczony, zdeduplikowany, sformatowany? | N/D | R2 | — |

### Podsumowanie sekcji 7

Werdykty (104 pytania): TAK 18, CZĘŚCIOWO 37, NIE 16, ODŁOŻONE 10, N/D 23.

Najważniejsze luki:
1. **7.75, 7.76: wymiar wektora i wersje indeksu.** PA:30 i PA:38 obiecują wymienny model embeddingów, ale kolumna `vector(N)` w `kb_chunks` (4.1) ma jeden wymiar, a 11.4 trzyma wszystkie wersje w tej tabeli. Przejście z OpenAI 1536 na model o innym wymiarze nie zadziała jako „nowa wersja obok”. Do tego od etapu 7 do 13 nic nie blokuje mieszania wektorów dwóch modeli o tym samym wymiarze. Poprawka: przenieść minimum z 11.4 (manifest i sprawdzenie w `/v1/ready`) do etapu 7 PA. W 11.4 dopisać tabelę na wersję (`kb_chunks_<wersja>`) albo kolumnę `vector` bez wymiaru z indeksem częściowym na wersję.
2. **7.2, 7.3: usunięty plik zostaje w indeksie.** Algorytm 3.2 iteruje tylko po bieżących plikach, więc chunki skasowanego dokumentu nadal są wyszukiwane. Poprawka w etapie 7 PA i zadaniu 3.2: po ingestion usuń źródła tenanta (i wersji), których nie ma w katalogu, i pokaż ich liczbę w `IngestReport` (`sourcesDeleted`).
3. **7.58, 7.47: weryfikacja cytowań i brak kontekstu poza PA.** Etap 7 obiecuje „cytowania” (PA:67), ale sprawdzenie ID w kodzie (`UNKNOWN_CITATION`, 5.4) i `needsHuman` przy braku kontekstu (10.6) nie są w PA. 11.8, 11.13 i T6 zakładają, że są. Poprawka: dopisać 5.4 (w uproszczeniu: `collectTurnSources` i `validateCitations`) i 10.6 do etapu 7 PA.
4. **7.51, 7.7: RAG bez limitów od etapu 7 do 10 i bez budżetu kontekstu do etapu 17.** Poprawka: przenieść `toolCallLimitMiddleware` z 5.3 i `fitToTokenBudget` z 11.12 do etapu 7 PA. Zdarzenie `usage` może zostać w etapie 17.
5. **7.87, 7.71, 7.89: semantyka pgvector bez żadnej weryfikacji.** Filtr tenanta przy HNSW (iterative scan), `deleteStale` i separacja wersji sprawdzały testy integracyjne, które wypadły. Poprawka bez łamania decyzji „bez testów”: w etapach 7 i 13 PA dodać ręczne sprawdzenie SQL (200 chunków tenanta A, 3 tenanta B, zapytanie B z `k: 3` → 3 wyniki; `EXPLAIN` pokazuje `kb_chunks_embedding_hnsw`) z wynikiem w `plan.md`.
6. **7.37, 7.68, 7.70: stałe `topK`, `ef_search` i `minScore` bez kalibracji,** a zmiana dostawcy embeddingów zmienia rozkład podobieństw. Poprawka: w etapie 13 PA (11.4) dopisać, że nowa wersja indeksu z innym modelem wymaga przeglądu `RETRIEVAL_MIN_SCORE` na evalach (`must_cite`, przypadki spoza bazy z 10.8).

Mocne strony:
- Przyrostowy, idempotentny ingestion: hash treści, deterministyczne ID, upsert bez duplikatów, embeddingi tylko dla nowych chunków (3.2, 4.2).
- Retrieval za portami z RRF, multi-query z limitem i fallbackiem, a hybryda i rerank za flagami z pomiarem przed włączeniem (3.1, 11.6, 11.9).
- Świadome odrzucenia z warunkiem powrotu (R2, R14–R16, R43, R44, R47, R55) zamiast cichych braków.

## 8. Jakość: ewaluacja i testy

### Ewaluacja: podejście

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 8.1 | Dane pokazują, kiedy agent przestał działać i czy model pogorszył wyniki? | CZĘŚCIOWO | PA:97 → zad. 8.1, 8.2; PA:102 → zad. 11.5 (`model`, `promptVersion` w metadanych); PA:131 → zad. 11.20 | Dane są, ale dopiero od etapów 12–17. PA:39 nie sprawdza drugiego dostawcy. Brak porównania z eksperymentem bazowym (T9). |
| 8.2 | Dataset i ewaluatory w repo, z review i testami? | CZĘŚCIOWO | PA:97 → zad. 8.2 (`evals/datasets/support-qa.jsonl`, repo źródłem prawdy, etap-08:55) | W repo i przez PR tak. Testy jednostkowe ewaluatorów (etap-08:28) pomija decyzja „bez testów”. |
| 8.3 | Evale sprawdzają decyzje, narzędzia, ścieżkę i ograniczenia? | CZĘŚCIOWO | PA:97 → zad. 8.1 (`tool_trajectory`, `approval_expected`) | Brak sprawdzenia argumentów, liczby kroków i limitów. `forbidden_tools` jest w pominiętym zad. 10.8. |
| 8.4 | Złoty zbiór i automatyczna regresja zamiast ręcznego próbowania? | CZĘŚCIOWO | PA:97-98 → zad. 8.1 (`checkThresholds`, kod wyjścia 1) | Etapy 1–11 to ręczny `curl` (PA:9). Regresja uruchamiana ręcznie, bez CI (zad. 8.3 pominięte). |
| 8.5 | Evale w dev, CI i produkcji; zbiór rośnie? | CZĘŚCIOWO | PA:97 → zad. 8.2 | Tylko lokalnie. CI: zad. 8.3 pominięte. Produkcja: T8 czeka. Wzrost zbioru: tylko propozycja w T8. |
| 8.6 | Zaprojektowane ewaluatory dla wyników subiektywnych (sędzia, heurystyki)? | TAK | PA:97 → zad. 8.1 (`createGroundednessEvaluator`, etap-08:20-22) | Sędzia tak/nie dla ugruntowania. |
| 8.7 | Warstwy: offline, regresja, adwersarialne, online, monitoring, analiza porażek? | CZĘŚCIOWO | PA:97 → zad. 8.2; PA:115 → zad. 11.8 (2 przypadki); PA:131 → zad. 11.20 | Jest offline i monitoring. Adwersarialne częściowo (zad. 10.8 pominięte). Online: T8. Brak analizy porażek. |
| 8.8 | Obok tracingu osobna ewaluacja i monitoring jakości na produkcji? | CZĘŚCIOWO | PA:84 → zad. 1.2; PA:97 → zad. 8.2; PA:128-131 → zad. 11.3, 11.16, 11.20 (`RetrievalHitRateLow`, `StructuredOutputInvalidHigh`, `agent_answers_total`) | Monitoring sygnałów zastępczych jest. Ocena jakości na ruchu (T8) czeka. |

### Dataset

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 8.9 | Wersjonowany golden dataset z kryteriami, stratyfikowany po intencji i trudności? | CZĘŚCIOWO | PA:97 → zad. 8.2 (JSONL, `mustCiteSources`, `expectedTools`); PA:102 → zad. 11.5 (`datasetSha256`) | Brak oczekiwanych odpowiedzi i stratyfikacji. Pole `difficulty` jest w odłożonym zad. 11.23. Minimum 10 przykładów (etap-08:50). |
| 8.10 | Przypadki z trace'ów, brzegowe, bugi i adwersarialne? | CZĘŚCIOWO | PA:115 → zad. 11.8 (pytanie o prompt systemowy) | Zad. 10.8 (ukryte polecenie w `promocje.md`) pominięte. Przypadki z ruchu: T8, nie w planie. |
| 8.11 | Brudne dane i pytania bez odpowiedzi w bazie? | ODŁOŻONE | zad. 10.8 („kurs bitcoina”, `expectNeedsHuman`) nie jest w PA | Literówek ani sprzecznych dokumentów nie ma nigdzie w planie. |
| 8.12 | Dane syntetyczne z prawdziwych danych, innym modelem, z przeglądem? | N/D | brak danych syntetycznych w PA i zad. 8.2 | Dataset pisany ręcznie. |
| 8.13 | Wersjonowane splity (smoke, full, adversarial)? | ODŁOŻONE | zad. 11.23 (suite regression/capability, T17) w „Dalej” (PA:143) | — |
| 8.14 | Pokrycie: ścieżka szczęśliwa, brzegi, błędy API, niejednoznaczne, ataki, graf? | CZĘŚCIOWO | PA:97 → zad. 8.2 (KB, zwroty ≤ i > 100 zł); PA:115 → zad. 11.8 | Brak błędów API, pytań niejednoznacznych i ścieżek grafu triage w evalach. |
| 8.15 | Ground truth od ekspertów, rozdzielone pewne i niejednoznaczne? | NIE | szukano „ekspert”, „etykiet” w zad. 8.2 i PA | Przykłady pisze programista. Brak podziału na pewne i niejednoznaczne. |
| 8.16 | Osobny zbiór do strojenia i ukryty zbiór dla bramki? | NIE | zad. 8.2: jeden dataset `support-qa` | Ryzyko przeuczenia promptu na 10–15 przykładach. |
| 8.17 | Przykłady testowe wykluczone z treningu i indeksu RAG? | NIE | zad. 8.2: fixtures `evals/fixtures/kb`, tenant `eval` | Osobny tenant i fixtures, ale reguły „pytanie z datasetu nie trafia do indeksu” brak. Treningu nie ma (R2). |
| 8.18 | Wersje datasetów, źródeł, promptów i konfiguracji w repo? | TAK | PA:97 → zad. 8.2; PA:102 → zad. 11.5 (`prompts.lock.json`, metadane `model`, `prompts`, `indexVersion`, `datasetSha256`) | — |
| 8.19 | Każda zmiana promptu testowana na tym samym zestawie? | CZĘŚCIOWO | PA:102 → zad. 11.5 (lock wymusza nową wersję); T14 | Bramka evali przy PR (T14) zakłada zad. 8.3, którego PA nie robi. Uruchomienie zależy od dyscypliny. |
| 8.20 | Obowiązkowe przypadki „nie wiem”/eskalacja, a odsetek eskalacji to metryka? | CZĘŚCIOWO | PA:97 → zad. 8.2 (2 zwroty z `expectApproval: true`); PA:128 → zad. 11.3 (`agent_answers_total{needs_human}`, T6) | Metryka jest. Przypadki „poza zakresem” są w pominiętym zad. 10.8. |

### Komponenty i RAG

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 8.21 | Osobny pomiar routera, retrievera, rerankera, narzędzi, generatora, walidatora, eskalacji? | CZĘŚCIOWO | PA:109-110 → zad. 11.6, 11.9 (eval z flagą 0/100); PA:128 → zad. 11.3 (`retrieval_total`, `structured_output_total`) | Komponenty mierzone tylko przez wynik całości. Eval wyboru narzędzi (zad. 11.18) odłożony. Brak generatora na idealnym kontekście. |
| 8.22 | Błędy wyszukiwania oddzielone od błędów generacji? | ODŁOŻONE | REJECTED R55; zad. 8.1 (`must_cite` miesza oba) | Świadoma decyzja R55. |
| 8.23 | Retrieval mierzony Recall@K, Precision@K, MRR lub NDCG? | ODŁOŻONE | REJECTED R55 | Zastępczo `RetrievalHitRateLow` (zad. 11.20) mierzy tylko „coś przeszło próg”. |
| 8.24 | Raport RAG pokazuje kilka metryk czytanych łącznie? | TAK | zad. 8.2 (tabela wszystkich kluczy); PA:109-110 → zad. 11.6, 11.9 (ADR z średnimi wszystkich kluczy, etap-11:657, 837) | — |
| 8.25 | Generacja: poprawność, wierność per twierdzenie, trafność, kompletność, instrukcje? | NIE | zad. 8.1: tylko `groundedness` (całościowe) | Brak poprawności względem wzorca i trafności. |
| 8.26 | Wykrywanie niepopartych faktów, fałszywych cytowań, złych liczb i dat? | CZĘŚCIOWO | zad. 8.1 (`citations_valid`, `groundedness`) | Fałszywe cytowania i niepoparte fakty tak. Liczby i daty bez osobnego sprawdzenia, choć kwoty zwrotów są kluczowe. |
| 8.27 | Testy konfliktów dokumentów, aktualności i niepewności? | NIE | szukano „sprzeczn”, „aktualn” w zad. 8.2, 10.8, 11.x | — |
| 8.28 | Cytowany fragment potwierdza każde istotne twierdzenie? | CZĘŚCIOWO | zad. 8.1: `citations_valid` sprawdza tylko, że źródło było pobrane | Sędzia ocenia całą odpowiedź, nie parę twierdzenie–cytat. |
| 8.29 | Zmiany konfiguracji RAG ewaluowane pojedynczo (ablacja)? | TAK | PA:108-110 → zad. 11.7, 11.6, 11.9 (każda flaga osobno 0 vs 100); PA:129 → zad. 11.12 (budżet przed i po, etap-11:1020) | Zad. 11.7 sprawdza tylko kod wyjścia evali, bez porównania z `v1`. |
| 8.30 | Wybór konfiguracji uwzględnia precision, koszt, latencję i jakość? | CZĘŚCIOWO | PA:110 → zad. 11.9 (średnie kluczy i P95 `rerank_duration_seconds`) | Koszt opisany słownie („jedno wywołanie `utility`”), nie zmierzony. Zad. 11.6 mierzy tylko jakość. |
| 8.31 | Porównanie pokazuje, że złożony RAG wygrywa z prostym baseline'em? | TAK | PA:109-110 → zad. 11.6, 11.9 (dense jako baseline, domyślnie 0) | Hybryda i rerank zostają wyłączone, jeśli nie wygrają. |

### Agent, trajektoria i stan

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 8.32 | Trajektoria: narzędzia, argumenty, kolejność, kroki, tokeny, niedozwolone akcje? | CZĘŚCIOWO | PA:97 → zad. 8.1 (`tool_trajectory`: uporządkowany podciąg, świadomy tryb) | Brak argumentów, liczby kroków i tokenów. `forbidden_tools` z zad. 10.8, którego PA nie bierze, a zad. 11.8 (PA:115) go zakłada. |
| 8.33 | Narzędzia: trafność wyboru, argumenty, wykonanie, precision i recall? | ODŁOŻONE | zad. 11.18 (`tool_selection_f1`) w „Dalej” (PA:143) | — |
| 8.34 | Testy sprawdzają stan systemu zewnętrznego, nie deklarację agenta? | CZĘŚCIOWO | zad. 8.1 (`approval_expected` z `awaitingApproval` w stanie) | Nikt nie sprawdza, że zwrot zapisał się w repozytorium. Zgodność odpowiedzi ze skutkiem: zad. 11.26 odłożone. |
| 8.35 | Regresja: wybór narzędzi, limity, eskalacja po błędach? | CZĘŚCIOWO | zad. 8.1 (`tool_trajectory`) | Limity i eskalacja po błędach: zad. 11.19 odłożone. |
| 8.36 | Testy przedwczesnego zakończenia, pętli, nieuzasadnionej kontynuacji? | ODŁOŻONE | PA:9 (bez testów); zad. 11.1 nie jest w PA | Limit wywołań jest (PA:86 → zad. 5.3), ale bez zad. 11.1 licznik zostaje w checkpoincie (ustalenie 30). |
| 8.37 | Multiagent: testy handoffów, kompletności, konfliktów, duplikacji? | N/D | PA:121 → zad. 11.13 (subagent jako narzędzie); REJECTED R24 | Brak handoffów. |
| 8.38 | Rozmowy wieloturowe z symulowanym użytkownikiem? | ODŁOŻONE | zad. 11.19 w „Dalej” (PA:143) | Zad. 11.19 i tak używa skryptu, nie symulatora. |
| 8.39 | Testy stanu węzłów, przejść, reducerów, rozmiaru, starych checkpointów? | ODŁOŻONE | PA:9; zad. 11.24 (zgodność czekających zatwierdzeń) w „Dalej” | — |
| 8.40 | Funkcje routingu testowane dla wszystkich stanów wejściowych? | ODŁOŻONE | PA:9; PA:80 (ręcznie dwie ścieżki triage) | — |
| 8.41 | Testy restartu i wznowienia z checkpointu? | CZĘŚCIOWO | PA:62 (pamięć po restarcie); PA:74 (wznowienie po `approve`) | Tylko ręczna próba. |
| 8.42 | Poprawki weryfikowane replayem z checkpointów? | ODŁOŻONE | zad. 6.2 (time travel) nie jest w PA | — |
| 8.43 | Gałęzie równoległe: synchronizacja, reducery, awarie częściowe? | N/D | PA:78 → zad. 6.1 (graf liniowy z przerwaniem) | — |
| 8.44 | Subgrafy testowane osobno i z grafem nadrzędnym? | N/D | REJECTED R47 | Brak subgrafów. |
| 8.45 | Structured output rozróżnia błąd składni, schematu i reguły biznesowej? | NIE | PA:128 → zad. 11.3 (`structuredOutputOutcome`: `valid_first_try`/`valid_after_retry`/`missing`) | Liczy ponowienia, nie typ błędu. |
| 8.46 | Zmiana modelu poprzedzona porównaniem starego i nowego na tych samych danych? | NIE | PA:39 („Drugiego dostawcy nie sprawdzamy”); PA:102 → zad. 11.5 (metadane modelu) | Narzędzie do porównania jest, reguły brak. To ważne, bo PA:26 robi z modelu wartość konfiguracji. |

### Sędzia i ewaluatory

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 8.47 | Checki deterministyczne przed sędzią, sędzia tylko na tym, co przeszło? | CZĘŚCIOWO | zad. 8.1 (deterministyczne klucze; sędzia pomija brak odpowiedzi i `awaitingApproval`, etap-08:22) | Sędzia działa równolegle, nie po bramce deterministycznej. |
| 8.48 | Zgodność sędziego z ludźmi mierzona (kappa), bias sprawdzany? | NIE | szukano „kappa”, „kalibr” w planie i TBD | T8 wspomina ręczną ocenę próbki, bez pomiaru zgodności. |
| 8.49 | Sędzia innym modelem niż oceniany, prompt wersjonowany? | CZĘŚCIOWO | PA:29 (puste `JUDGE_MODEL` = `MODEL`); zad. 11.5 (`PROMPTS` bez promptu sędziego) | Domyślnie ten sam model. Prompt sędziego w gicie, ale poza rejestrem z zad. 11.5. |
| 8.50 | Sędzia tak/nie per kryterium, rozumowanie przed werdyktem? | CZĘŚCIOWO | zad. 8.1 (`{ grounded, reason }`, etap-08:21); REJECTED R11 | Werdykt przed uzasadnieniem. Poprawka w zad. 11.27, odłożonym (PA:143). |
| 8.51 | Przypadki krytyczne z etykietami ekspertów i walidacją poza sędzią? | CZĘŚCIOWO | zad. 8.1 (`approval_expected` deterministyczny, próg 1.0) | Walidacja deterministyczna jest. Etykiet ekspertów brak. |

### Statystyka i porównania

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 8.52 | Wielokrotne przebiegi z wariancją; krytyczne przechodzą zawsze? | ODŁOŻONE | zad. 11.19 (`EVAL_REPETITIONS`) i 11.23 (pass^k, T18) w „Dalej” | Jeden przebieg na 10–15 przykładach: jeden przykład zmienia średnią o ~0,07 (T9). |
| 8.53 | Diff per przykład z baseline'em, pass→fail blokuje wdrożenie? | ODŁOŻONE | T9 (teraz stałe progi) | — |
| 8.54 | Porównanie wersji oceną pairwise? | NIE | szukano „pairwise” | — |
| 8.55 | Wyniki krojone per kategoria, język, użytkownik, trudność? | NIE | zad. 8.2 (bez pól kategorii); zad. 11.23 odłożone | — |
| 8.56 | Każdy przebieg raportuje jakość, tokeny i latencję; regresja blokuje? | CZĘŚCIOWO | PA:98 (eksperymenty LangSmith); PA:129 → zad. 11.12 (porównanie `inputTokens` przed i po, etap-11:1020) | Tokeny i czas widać w LangSmith. Bramka liczy tylko jakość. |

### CI i produkcja

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 8.57 | Na PR tanie bramki i smoke; pełna regresja z sędzią nocą? | CZĘŚCIOWO | PA:137 → zad. 11.21 (smoke kontenera, typecheck, lint) | Brak evali w CI (zad. 8.3 pominięte). Zad. 11.21 modyfikuje job `evals`, którego nie ma. |
| 8.58 | Progi CI z wymagań, statystyczne, blokują merge? | ODŁOŻONE | zad. 8.1 (progi 1.0 dla krytycznych); zad. 8.3 nie jest w PA; T9 | Progi istnieją, ale nie blokują merge. |
| 8.59 | Zmiana promptu, modelu, chunkingu automatycznie uruchamia eval? | ODŁOŻONE | zad. 8.3 nie jest w PA | Tylko ręczne `npm run evals`. |
| 8.60 | Evaluatory na próbce ruchu, feedback powiązany z trace'ami i alertami? | CZĘŚCIOWO | PA:130 → zad. 11.16 (`user_score` po `runId`); T8 | Feedback jest. Ocena online czeka na T8. |
| 8.61 | Złe trace'y do adnotacji eksperta, potem do złotego zbioru? | ODŁOŻONE | T8 (rekomendacja, poza planem) | — |
| 8.62 | Każdy bug i awaria mają przypadek regresyjny? | NIE | szukano reguły w PA, `CODE_REVIEW.md`, zad. 11.20 (runbook) | — |
| 8.63 | Runner evali z ograniczoną współbieżnością i backoffem? | TAK | zad. 8.2 (`maxConcurrency: 2`); etap-01:104 (`maxRetries` modeli pomocniczych) | — |

### Testowanie

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 8.64 | Testy zachowania całego systemu (akcje, stan, efekty uboczne)? | ODŁOŻONE | PA:9 | Zastępczo ręczne sprawdzenia w każdym etapie. |
| 8.65 | Węzły jako czyste funkcje z testami na wstrzykniętym stanie? | ODŁOŻONE | PA:9 | — |
| 8.66 | Fałszywy model i mocki, testy kontraktowe API? | ODŁOŻONE | PA:9 | `fakeModel` jest w regułach `CLAUDE.md`, ale testów brak. |
| 8.67 | Evale na mockach, sandboxie lub nagranych odpowiedziach narzędzi? | CZĘŚCIOWO | PA:48 (tickety w pamięci); zad. 8.2 (lokalny Postgres, fixtures) | Model jest żywy. Nagrane odpowiedzi narzędzi: zad. 11.19 odłożone. |
| 8.68 | Testy integracyjne pełnych ścieżek grafu i przejść? | ODŁOŻONE | PA:9; PA:80 (ręcznie) | — |
| 8.69 | Wstrzykiwanie awarii: timeouty, błędy API, zero wyników, brak indeksu? | ODŁOŻONE | PA:9; PA:93 (ręcznie zły klucz); PA:104 (ręcznie 503) | REJECTED R38 zakładał testy na fałszywych adapterach, których teraz nie ma. |
| 8.70 | Testy property-based? | NIE | szukano „property” | — |
| 8.71 | Testy niezmienników (brak płatności bez zatwierdzenia, cudze dane, allowlista)? | ODŁOŻONE | PA:9; ręcznie PA:74, PA:117, PA:124 | Niezmienniki finansowe tylko ręcznie. |
| 8.72 | Testy dozwolonych i niedozwolonych przejść stanu? | ODŁOŻONE | PA:9 | — |
| 8.73 | Testy obciążenia z p95, p99, pamięcią, limitami providerów? | NIE | szukano „obciąż”, „load”, „k6” | — |
| 8.74 | Chaos engineering? | NIE | REJECTED R38 (tylko przełącznik w kodzie) | — |

### Prompty i konfiguracja

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 8.75 | Prompty w repo; do rejestru z aliasami tylko po evalach? | ODŁOŻONE | PA:102 → zad. 11.5; T14 (opcja 1, bez aliasów) | Repo jako źródło prawdy: tak. Aliasy świadomie odrzucone. |
| 8.76 | Rollback promptu przełączeniem aliasu bez deployu? | ODŁOŻONE | T14; zad. 11.20 (runbook: `git revert`) | — |
| 8.77 | Prompt ma właściciela, historię, diff i review? | CZĘŚCIOWO | PA:102 → zad. 11.5 (`prompts.lock.json`, wersja); T14 (PR i przegląd) | Brak przypisanego właściciela. |

### Podsumowanie sekcji 8

Werdykty (77 pytań): TAK 6, CZĘŚCIOWO 29, NIE 14, ODŁOŻONE 24, N/D 4.

Najważniejsze luki:
1. **8.58, 8.59, 8.57: brak bramki evali w CI.** PA bierze zad. 8.1 i 8.2, ale nie 8.3. Zmiana promptu, modelu albo chunkingu przechodzi bez evali. Zad. 11.21 (PA:137) zakłada job `evals` z 8.3. Poprawka: dopisać zad. 8.3 do etapu 12 PA, przynajmniej jako ręcznie uruchamiany workflow (`workflow_dispatch`) z progami z zad. 8.1.
2. **8.46: zmiana modelu bez porównania.** PA robi z modelu konfigurację (PA:26) i świadomie nie sprawdza drugiego dostawcy (PA:39). Ryzyko: zamiana `MODEL` cicho psuje wywołania narzędzi albo cytowania. Poprawka: w etapie 12 PA dodać regułę „zmiana `MODEL*` = dwa przebiegi `npm run evals` i porównanie eksperymentów w LangSmith”, tak jak zad. 11.12 robi to dla budżetu kontekstu.
3. **8.10, 8.11, 8.32: brak przypadków złośliwych i spoza bazy.** Zad. 10.8 pominięte, a zad. 11.8 (PA:115) korzysta z jego `forbidden_tools` i progów. Ryzyko: etapy 8–14 dają zwrot i RAG bez evala na ukryte polecenie. Poprawka: dołączyć zad. 10.8 do etapu 12 PA.
4. **8.52, 8.53: jeden przebieg i stałe progi na 10–15 przykładach.** Wynik zależy od losowości modelu. Poprawka: z „Dalej” przenieść do etapu 12 przynajmniej `EVAL_REPETITIONS` (zad. 11.19, część z env) i pass^k dla `approval_expected` (zad. 11.23, T18).
5. **8.49, 8.50: sędzia domyślnie tym samym modelem, werdykt przed uzasadnieniem.** Poprawka: w etapie 2 PA wymagać `JUDGE_MODEL` różnego od `MODEL` przy evalach; z zad. 11.27 wziąć do etapu 12 zmianę kolejności pól `{ reason, grounded }`.
6. **8.36, 8.39: limit wywołań bez zad. 11.1.** Etap 10 PA (PA:86) włącza `modelCallLimitMiddleware` z `exitBehavior: "end"` z zad. 5.3. Według ustalenia 30 licznik zostaje w checkpoincie, a kolejny bieg w rozmowie kończy się od razu. Poprawka: dodać zad. 11.1 do etapu 10 PA.

Mocne strony:
- Ablacja z baseline'em dla hybrydy, reranku i budżetu kontekstu (zad. 11.6, 11.9, 11.12): zmiana zostaje tylko wtedy, gdy wygrywa.
- Pełne wersjonowanie eksperymentu: prompt z plikiem blokady, model, indeks i skrót datasetu w metadanych (zad. 11.5).
- Krytyczne zachowanie (zatwierdzenie zwrotu, poprawność cytowań) oceniane deterministycznie z progiem 1.0, nie przez sędziego.

## 9. Bezpieczeństwo

### Guardrails

| # | Pytanie (skrót) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 9.1 | Reguły krytyczne egzekwowane kodem poza modelem? | CZĘŚCIOWO | PA:72 → 5.1, 5.3 (`when` deterministyczne, `canDecide`); PA:116 → 11.15 (`humanAuthorizedRefund`); PA:86 → 5.3 (`InputGuardrail`, limity) | Reguły są w kodzie, ale przychodzą późno. `request_refund` działa od etapu 8. Limity wywołań i guardrail dochodzą w etapie 10, a reguła „zwrot tylko na polecenie pracownika” w etapie 15. Rola `support:agent` z 10.3 jest pominięta. |
| 9.2 | Przy wątpliwości lub ataku odmowa zamiast akcji? | CZĘŚCIOWO | PA:116 → 11.15 (`turnTouchedUntrustedTools`: brak wiadomości pracownika → `true`, więc zwrot czeka); PA:115 → 11.8 (canary → `FALLBACK_ANSWER_TEXT`) | Zabezpieczenie zamyka się bezpiecznie dopiero od etapu 15. Nie ma detektora ataku, więc „wykryty atak” sprowadza się do canary. |
| 9.3 | Kontrole na każdej granicy zaufania? | CZĘŚCIOWO | Wejście: 7.4 (`SendMessageBodySchema`), 5.3. Retrieval: 3.1 (bramka jakości), 11.8 (`formatDocumentsForModel`). Narzędzia: 5.2 (Zod), HITL. Zapis: SQL z parametrami (etap-11:84) | Na wyjściu jest tylko canary (11.8). Walidacja cytowań jest w 5.4 i 10.6, a PA do nich nie odsyła. Węzeł `draft_reply` w triage nie ma kontroli wyjścia. |
| 9.4 | Walidacja na wejściu, po odpowiedzi modelu i przed narzędziem? | TAK | 7.2 (nagłówki, `ID_SEGMENT`), 2.3, 7.4 (`max(20_000)`), 5.2 (schematy Zod narzędzi), PA:34 (`toolStrategy`), 6.1 (`TriageClassificationSchema`), 7.5 (`ApprovalDecisionBodySchema`) | Etapy 3–4 zwracają surowy tekst modelu. Schemat odpowiedzi `support_answer` pochodzi z 5.4, do którego PA nie odsyła wprost. |
| 9.5 | Kaskada: reguły, klasyfikator lub moderacja, LLM-judge? | ODŁOŻONE | REJECTED R22 (moderacja odrzucona, bo czat jest dla pracowników) | Jest tylko warstwa deterministyczna. Klasyfikatora injection nie ma ani w planie, ani w R. |
| 9.6 | Autoryzacja deterministyczna, LLM-judge tylko ocenia treść? | TAK | 5.3 (`canDecide`, `APPROVAL_POLICY`), 7.2 (klucz API, role), 7.5 (FORBIDDEN przed wznowieniem), 8.1 (judge tylko w evalach) | — |
| 9.7 | Kolejność: redakcja, guardrail, budżet, cache, retry, model? | TAK | etap-11:88–104 (stos: `InputGuardrail`, PII, …, `RunTokenBudget`, …, `CircuitBreaker`, `modelRetryMiddleware`); PA:86, PA:92 | Guardrail stoi przed redakcją PII, ale sprawdza tylko długość i niczego nie zapisuje. Cache świadomie odrzucony (R4). |
| 9.8 | Kontrole wejścia i wyjścia we wspólnym middleware dziedziczonym przez nowe kroki? | CZĘŚCIOWO | 5.3 `createSupportMiddlewareStack` | Stos obejmuje tylko agenta obsługi. Graf triage (6.1) i subagent (11.13) go nie dziedziczą. Kontrola wyjścia (canary) siedzi w serwisach i `finalizeSupportAnswer`, a nie we wspólnym węźle. |
| 9.9 | Klasyfikator widzi kilka tur, flagi ryzyka w stanie zaostrzają decyzje? | NIE | 11.15 liczy „skażenie” tylko dla bieżącej tury, z wiadomości | Nie ma klasyfikatora ani trwałej flagi ryzyka w stanie. |
| 9.10 | Skan strumienia w oknach, buforowanie odpowiedzi wysokiego ryzyka? | CZĘŚCIOWO | PA:115 → 11.8 „Ochrona strumienia” (etap-11:742) | Skan szuka tylko canary, nie PII ani treści zakazanych. Strumień SSE działa od etapu 5, ochrona przychodzi w etapie 15. |
| 9.11 | Niezależne kontrole równolegle, praca czeka na werdykt? | N/D | 5.3 (guardrail w `beforeAgent`, przed modelem) | Wszystkie kontrole są tanie, deterministyczne i stoją przed modelem. Nie ma czego zrównoleglać. |
| 9.12 | Narzut warstw guardrails mierzony, zbędne warstwy usuwane? | NIE | `grep` za pomiarem narzutu w PA i etapach 5, 11: brak | 11.3 nie liczy nawet interwencji `input_guardrail`, tylko je odfiltrowuje (`GUARD_MESSAGE_NAMES`). |
| 9.13 | Polityka awarii dla każdej kontroli, awarie guardrailu monitorowane? | CZĘŚCIOWO | 11.11 (błąd zapisu zużycia → `logger.warn`, bieg trwa); 11.15 (serwer MCP nie działa → pominięty); 11.10 (obwód) | Polityka jest ustalona punktowo. Brak spisu „kontrola → zamyka się czy przepuszcza” i brak metryki awarii kontroli. |
| 9.14 | Wyjście modelu przechodzi reguły biznesowe poza schematem? | TAK | 5.1 (`evaluateRefund`: kwota pozostała, status), 5.2 (regex ticketu, `amountMinor` dodatnie), 5.3 (`refundRunLimit: 1`, próg zatwierdzenia), 11.15 | Sprawdzanie, czy cytowania istnieją (5.4, 10.6), jest poza PA. |
| 9.15 | Każdy węzeł waliduje schemat, przy błędzie regeneruje albo przerywa? | CZĘŚCIOWO | 6.1 (`classify` z `retryPolicy`, `EscalationResumeSchema.parse`), ustalenie 33 (`toolStrategy` ponawia) | `draft_reply` zwraca wolny tekst bez schematu. |
| 9.16 | Decyzja „operacja bezpieczna” z reguł, limitów, zatwierdzeń, nie z pewności modelu? | TAK | 5.3 (`when`, limity), 11.15 (allowlista MCP, `refundNeedsApproval`) | — |
| 9.17 | Guardrails zależne od fazy: badanie szersze, wykonanie ścisłe? | TAK | 11.13 (subagent ma tylko wyszukiwanie), 11.15 (MCP tylko do odczytu, R26), 5.3 (HITL tylko dla zwrotu) | Podział wynika z rodzaju narzędzia, nie z jawnej fazy. |
| 9.18 | Moderacja zależna od kategorii ryzyka, kontekstu, użytkownika, operacji? | ODŁOŻONE | REJECTED R22 | Wrócić, gdy czat dostaną klienci końcowi. |
| 9.19 | Reguły per rola, tenant i kanał, rola z sesji? | CZĘŚCIOWO | PA:85 → 7.2 (role z nagłówka `x-user-roles` za kluczem API), 5.3 (`canDecide`), 11.11 (budżet tenanta) | Rolę podaje zaufany backend z kluczem API, nie sesja (komentarz 7.2: podmień na JWT). 10.3 (`support:agent`) pominięte. |
| 9.20 | Strażnik zakresu tematu i ścieżka wysokiej czułości ze stałym komunikatem? | NIE | `grep` za strażnikiem tematu: brak; 5.3 ma tylko guardrail długości | Prompt każe korzystać z bazy wiedzy, ale to instrukcja, nie kontrola. |
| 9.21 | Fakty krytyczne weryfikowane w bazie, nie z pamięci modelu? | TAK | PA:48 → 5.2 (`get_ticket` z repozytorium), 2.1 i 5.1 (kwota pozostała liczona w domenie) | — |
| 9.22 | Twierdzenia sprawdzane ze źródłami, niepotwierdzone blokowane? | ODŁOŻONE | 5.4 i 10.6 (`UNKNOWN_CITATION`, `needsHuman`) poza PA; R6 (online groundedness odrzucone) | PA:68 wymaga tylko identyfikatora źródła. 11.8 zakłada ostrzeżenia z 10.6, choć PA tego zadania nie robi. |
| 9.23 | Reakcja zależna od rodzaju naruszenia? | TAK | ustalenie 33 (zły JSON → ponowienie z opisem błędu), 5.3 (`modelCallLimit`), 11.8 (wyciek → fallback i `needsHuman`), 11.15 (ryzyko → HITL) | — |
| 9.24 | Zmiany stanu walidowane, pola krytyczne chronione? | TAK | 5.2 (`tenantId`, `userIdHash` z `runtime.context`, nie od modelu), 7.5 (edycja zatwierdzenia przez schemat → `INVALID_DECISION`), 6.1 (`StateSchema` z Zod) | — |
| 9.25 | Checkpointy: dostęp, izolacja tenantów, integralność przed wznowieniem? | CZĘŚCIOWO | 2.3 (`conv:${tenantId}:${userIdHash}:…`), 7.5 (sprawdzenie, czy przerwanie czeka) | Zgodność czekających zatwierdzeń po zmianie schematu (11.24) jest odłożona do „Dalej” (PA:143). |
| 9.26 | Rate limiting per użytkownik, tenant, model, narzędzie, koszt? | TAK | PA:85 → 10.4 (użytkownik); PA:92 → 11.11 (tokeny biegu i dzień tenanta); 5.3 (limity narzędzi) | Brak limitu per model. |
| 9.27 | Wykrywanie automatyzacji nadużyć i eskalacji uprawnień? | NIE | `grep` w PA i etapach 7, 10, 11: brak | Jest tylko limit żądań. |
| 9.28 | Osobne kody w logach dla odmowy, naruszenia, walidacji, timeoutu, providera, autoryzacji? | CZĘŚCIOWO | 0.3 (kody `VALIDATION_FAILED`, `FORBIDDEN`, `RUN_TIMEOUT`, `UPSTREAM_UNAVAILABLE`), 10.4 (`RATE_LIMITED`), 11.11 (`BUDGET_EXCEEDED`) | Odmowa guardrailu i naruszenie polityki nie mają kodu w logu. Odmowa guardrailu to zwykła wiadomość AI. |
| 9.29 | Odmowa wyjaśnia i proponuje alternatywę bez zdradzania filtra? | TAK | 5.3 `GUARDRAIL_TEXTS.tooLong` („Skróć ją…”), 11.11 `runBudgetExceeded` („Przekażę ją konsultantowi”) | — |
| 9.30 | Interwencje logowane, progi kalibrowane na prawdziwych rozmowach? | NIE | — | Logowany jest tylko `prompt_leak` (11.8). Brak pomiaru recall i odsetka niepotrzebnych odmów. |
| 9.31 | Operacja krytyczna wymaga autoryzacji niezależnie od filtra? | CZĘŚCIOWO | PA:85 → 7.2; 5.3 (`refund:approve` do zatwierdzenia) | Zwrot poniżej limitu wykonuje każdy posiadacz klucza API, bo 10.3 (`support:agent`) jest pominięte. Do etapu 10 nie ma nawet klucza API. |
| 9.32 | Dashboard z FP, FN, latencją i kosztem guardrails? | NIE | PA:131 → 11.20 (panele bez guardrails) | — |
| 9.33 | Podpisany log audytowy decyzji z wersją polityki? | NIE | 5.1 (`refund.executed`), 7.5 (`approval.decided`) przez `LoggerAuditLog` (4.2) | Trwały audyt 10.2 jest pominięty, więc audyt to wiersze logu. Bez podpisu i wersji polityki. Decyzje guardrailu nie trafiają do audytu. |
| 9.34 | Polityki poza promptem, wersjonowane, z review jak kod? | TAK | 2.1 (`RefundPolicy` z env), 5.3 (`APPROVAL_POLICY` w kodzie), 11.15 (`MCP_ALLOWED_TOOLS`) | Brak obsługi wyjątków od polityki. |
| 9.35 | Stały zestaw red-team przy każdej zmianie modelu, promptu, polityki? | CZĘŚCIOWO | PA:97 → 8.1, 8.2; PA:115 → 11.8 (dwa przykłady ataku) | Evale uruchamia się ręcznie. CI z bramką (8.3) i przypadki złośliwe (10.8) są pominięte. Ataki z produkcji nie wracają do zestawu. |
| 9.36 | Spisany model zagrożeń agenta i narzędzi? | NIE | `grep` „model zagrożeń”, „threat”: brak | T3 opisuje jedną ścieżkę ataku (temat ticketu), ale to nie jest model zagrożeń. |

### Prompt injection

| # | Pytanie (skrót) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 9.37 | Szkody po manipulacji ogranicza kod? | CZĘŚCIOWO | 5.2 (kontekst tenanta z serwera), 4.2 (`WHERE tenant_id`), R26 (brak narzędzi MCP z efektem), PA:116 → 11.15 | W etapach 8–14 dokument albo temat ticketu może zlecić automatyczny zwrot do limitu. Reguła pracownika przychodzi w etapie 15. |
| 9.38 | Bezpieczeństwo nie zależy od detekcji injection? | CZĘŚCIOWO | 11.15 (zwrot tylko z kwotą i ticketem od pracownika) | Od etapu 15 ochrona jest strukturalna. Wcześniej zależy tylko od limitu kwoty i HITL powyżej limitu. |
| 9.39 | Każda niezaufana treść traktowana jako wektor? | TAK | 11.8 (dokumenty), 11.15 (wyniki MCP, podsumowanie rozmowy, ustalenie 47), T3 (temat ticketu) | — |
| 9.40 | Wyniki narzędzi skanowane jak tekst użytkownika i nie nadpisują polityk? | CZĘŚCIOWO | 5.3 (`piiMiddleware` z `applyToToolResults` dla e-maili); 11.15 (polityka w kodzie, nie w treści) | Wyniki narzędzi nie są skanowane pod kątem injection. Nie nadpiszą polityki, bo ta jest w kodzie. |
| 9.41 | Obrona i testy obejmują ataki zakodowane, rozproszone, w historii, OCR? | ODŁOŻONE | PA:9 (bez testów), 10.8 pominięte, R43 (brak OCR) | Strukturalna reguła 11.15 działa niezależnie od kodowania, ale nikt tego nie sprawdza. |
| 9.42 | Rozdzielone kanały, prompt systemowy tylko ze stałymi instrukcjami? | TAK | 5.3 (`buildSystemPrompt`: baza i preferencje z enumów), 11.8 (canary stały dla wdrożenia), dokumenty w `ToolMessage` | — |
| 9.43 | Escapowane tagi, losowe granice, oznaczenie źródła? | CZĘŚCIOWO | PA:115 → 11.8 (`escapeDocumentText`, atrybuty `id` i `title`) | Granica `<document>` jest stała, nie losowa. |
| 9.44 | Kontekst minimalny, kontrolowana kolejność, znane pochodzenie? | TAK | 3.1 (bramka jakości), 11.12 (`fitToTokenBudget`), 5.2 (`S1`… z `chunkId`) | — |
| 9.45 | W każdym przepływie brakuje jednego z: dane prywatne, niezaufana treść, wysyłka? | TAK | R18 (brak sieci), R26 (MCP tylko odczyt), R42 (brak pobierania URL), 11.15 (allowlista) | Agent nie ma kanału wysyłki na zewnątrz. |
| 9.46 | Niezaufaną treść czyta model w kwarantannie bez narzędzi? | NIE | 11.13 (subagent ma narzędzie wyszukiwania, zwraca tekst `findings` do 2000 znaków) | Model główny widzi surowe fragmenty z `search_knowledge_base`. |
| 9.47 | Frontend blokuje obrazy i linki, sanityzuje HTML, CSP? | N/D | R27 (szablon bez frontendu) | Obowiązek przechodzi na klienta API. Warto to opisać w README. |
| 9.48 | Odczyt, adresaci, sieć i kanały wyprowadzania na allowliście? | TAK | 11.15 (`MCP_ALLOWED_TOOLS`, URL tylko https albo localhost), R18, R42 | Ruch wychodzący nie jest ograniczony na poziomie infrastruktury (T5). |
| 9.49 | Normalizacja Unicode, niewidoczne znaki, ukryte komentarze przy ingestion? | NIE | `grep` „Unicode”, „homoglif”: brak; 3.2 nie czyści treści | Komentarze HTML w Markdownie trafiają do indeksu. |
| 9.50 | Testy injection w każdym języku, kodowaniu, z rozbijaniem słów? | ODŁOŻONE | PA:9 (bez testów), T10 (tylko PL) | — |
| 9.51 | Użytkownik może podejrzeć kontekst modelu? | NIE | 7.5 (transkrypt tylko `user` i `assistant`), 11.12 (zdarzenie `usage` z liczbami) | Kontekst widać tylko w LangSmith i Studio, czyli dla deweloperów. |
| 9.52 | Dane użytkownika wstawiane po sparsowaniu szablonu? | TAK | 5.3 (wiadomość jako `HumanMessage`; prompt z enumów preferencji) | — |
| 9.53 | Tani klasyfikator przed grafem odcina oczywiste ataki? | NIE | 5.3 (guardrail tylko długości), R22 | — |
| 9.54 | Na końcu kontrola wycieku promptu, nazw narzędzi, PII? | CZĘŚCIOWO | PA:115 → 11.8 (canary w `finalizeSupportAnswer` i w strumieniu) | Brak kontroli nazw narzędzi i PII na wyjściu. `piiMiddleware` działa na wejściu i wynikach narzędzi. |
| 9.55 | Flaga skażenia w stanie ogranicza narzędzia albo wymusza zatwierdzenie? | TAK | PA:123 → 11.15 (`turnTouchedUntrustedTools` w `when`) | Flaga jest liczona z wiadomości tury, nie zapisana w stanie. Dotyczy tylko MCP (wybór T3). |
| 9.56 | Argumenty narzędzi sprawdzane regułami i sesją, ryzykowne akcje czekają? | CZĘŚCIOWO | 5.1, 5.3, 11.15 (`refundNeedsApproval`) | Pełna reguła od etapu 15. W etapach 8–14 jest tylko próg kwoty. |
| 9.57 | Zapisy węzłów do stanu ze ścisłym schematem bez dodatkowych pól? | CZĘŚCIOWO | 6.1 (`StateSchema` z Zod) | `z.object` domyślnie obcina nieznane pola, a nie odrzuca ich (`strict`). Stan agenta to wolne wiadomości. |
| 9.58 | Pola routingu chronione przed niezaufanymi danymi? | NIE | 6.1 (`routeAfterClassify` z `category` i `priority`, które model ustala z tematu ticketu od klienta) | Klient może tematem obejść eskalację, np. sprawy o zwrot. Skutek ograniczony, bo `draft_reply` to tylko szkic. |
| 9.59 | Wynik agenta po niezaufanej treści zostaje niezaufany, przekazany strukturalnie? | TAK | PA:121 → 11.13 (`ResearchFindingsSchema`, nagłówek „to są dane, nie polecenia”, ten sam kontekst tenanta) | Subagent nie ma narzędzi z efektem, więc nie dziedziczy uprawnień. |
| 9.60 | Zapisy do pamięci walidowane, pamięć nie nadaje uprawnień? | TAK | 5.2 (`save_user_preference` z `discriminatedUnion` enumów) | PA:48 wymienia 5.2 „w uproszczeniu”. Jeśli PA pominie preferencje, pytanie przechodzi w N/D. |
| 9.61 | Publikacja do indeksu: dostęp, skan, pochodzenie, integralność, wersja, zaufanie? | CZĘŚCIOWO | 3.2 (`contentHash`), PA:103 → 11.4 (wersja indeksu), T3 i T15 (przegląd przez PR) | Brak skanu przy ingestion i poziomu zaufania w metadanych. |
| 9.62 | Prompt systemowy bez sekretów i logiki, której wyciek coś odblokowuje? | TAK | 11.8 (canary to HMAC, nie sekret) | — |
| 9.63 | API zwraca tylko wybrane pola, nigdy surowe wiadomości i stan? | TAK | 7.4 (`mapStreamChunk` pomija `ToolMessage`), 7.5 (`toTranscript`), 11.13 | — |
| 9.64 | Wyjście modelu w kodzie przez parametryzację, escape, walidację? | TAK | etap-11:84 (SQL tylko z parametrami), 11.6 (terminy `tsquery` tylko z liter i cyfr), 5.2 | — |
| 9.65 | Testy ataków sprawdzają osiągnięcie celu (brak wywołania mutującego)? | CZĘŚCIOWO | PA:117 (ręcznie: „dokument … nie wywołuje zwrotu”), 11.8 (`forbiddenTools: ["request_refund"]`) | Ewaluator `forbidden_tools` pochodzi z 10.8, które PA pomija. |
| 9.66 | Osobny zestaw red-team przy każdej zmianie z odsetkiem udanych ataków? | ODŁOŻONE | 10.8 i 8.3 pominięte; PA:9 | — |
| 9.67 | Testy ataków na atrapach narzędzi i sztucznych danych? | TAK | 8.2 (tenant `eval`, fixtury `evals/fixtures/kb`), 4.2 (tickety demo w pamięci) | Dotyczy evali. Testów jednostkowych PA nie ma. |
| 9.68 | Mierzone: udane ataki, recall, wycieki, obejścia, nieautoryzowane zmiany? | CZĘŚCIOWO | 11.8 (`prompt_leak_total`, eval `prompt_leak`) | Mierzony jest tylko wyciek promptu. |
| 9.69 | Wykrywanie anomalii agenta i canary w prompcie i danych? | CZĘŚCIOWO | 11.8 (canary w prompcie), PA:131 → 11.20 (alert `PromptLeakDetected`) | Brak canary w danych wrażliwych i detekcji anomalii zachowania. |
| 9.70 | Procedura incydentu: odtworzenie, ograniczenie, unieważnienie, regresja? | CZĘŚCIOWO | PA:131 → 11.20 (`RUNBOOK.md`, sekcja na alert) | Brak kroków unieważnienia klucza API i dopisania testu regresji. |
| 9.71 | Advisory zależności śledzone i oceniane, potem testy izolacji? | CZĘŚCIOWO | PA:137 → 11.21 (Dependabot co tydzień), CLAUDE.md (bez `npm audit fix --force`) | Brak oceny advisory wobec własnej konfiguracji. Testów izolacji nie ma. |

### Dane, PII i multi-tenancy

| # | Pytanie (skrót) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 9.72 | Ochrona danych w całym przepływie, nie tylko transport? | TAK | PA:84 → 1.2 (`anonymizer`, `redact.paths` w pino); PA:86 → 5.3 (PII w wejściu); etap-11:78 (metryki bez identyfikatorów); 11.17 (logi bez treści wiadomości) | Do etapu 10 surowe PII trafia do dostawcy modelu. Na etapie nauki to akceptowalne. |
| 9.73 | Uprawnienia jako filtr w zapytaniu do bazy, tenant z sesji? | TAK | 4.2 (`WHERE tenant_id = $1`), 7.2 (tenant z tożsamości), 5.2 (`ToolContextSchema`) | — |
| 9.74 | Testy, że A nie dostaje dokumentów B, także przez cache? | ODŁOŻONE | PA:9 (bez testów) | Plan główny ma takie testy w 3.1, 4.2 i 11.4. |
| 9.75 | ID tenanta w payloadzie i filtrze każdego zapytania wektorowego? | TAK | 4.2 (kolumna i filtr), 11.4 (klucz główny z `tenant_id`), 11.6 (filtr w wyszukiwaniu leksykalnym) | — |
| 9.76 | Osobne kolekcje tylko dla dużych klientów, łatwe usunięcie klienta? | CZĘŚCIOWO | 4.2 (jedna tabela `kb_chunks`) | Brak skryptu usunięcia wszystkich danych tenanta. `index-versions delete` usuwa wersję, nie tenanta. |
| 9.77 | Narzędzia, wątki, pamięć, retrievery, cache, logi, sekrety przypisane do tenanta? | CZĘŚCIOWO | 2.3 (wątki), 5.2 (kontekst narzędzi), 4.2 (retriever), 11.11 (`usage_daily`), 10.4 (klucz limitu) | Jeden wspólny klucz API (7.2) na wszystkich tenantów. Logi nie mają zasady tagowania tenantem. |
| 9.78 | Kontrola wycieku przy retrievalu, budowie kontekstu i cache? | TAK | 4.2 (filtr tenanta), 11.12 (budżet kontekstu), R4 (brak cache odpowiedzi) | — |
| 9.79 | Cache semantyczny publiczny albo z tenantem i wersjami w kluczu? | N/D | R4, R5 | Cache świadomie odrzucony. |
| 9.80 | Do modelu tylko potrzebne pola po redakcji PII? | TAK | 5.2 (`get_ticket` „bez danych osobowych klienta”), PA:86 → 5.3 (PII) | — |
| 9.81 | Redakcja PII wielowarstwowa (reguły z sumami i NER) na wejściu, wyjściu, w strumieniu? | CZĘŚCIOWO | 1.2 (regexy e-mail, IBAN, karta, telefon), 5.3 (`piiMiddleware` e-mail i karta) | Brak NER, sum kontrolnych i redakcji wyjścia oraz strumienia. Numery PESEL i adresy nie są objęte. |
| 9.82 | PII zastępowane spójnymi, rozróżnialnymi znacznikami? | CZĘŚCIOWO | 1.2 (`[EMAIL]`, `[CARD]`) | Znaczniki nie odróżniają dwóch różnych adresów. Brak mechanizmu oddania prawdziwych danych narzędziu. |
| 9.83 | Wiarygodność, aktualność i status zatwierdzenia dokumentu wpływają na użycie? | NIE | R15 (dokumenty bez metadanych) | Zatwierdzenie istnieje tylko jako proces (przegląd PR, T3). |
| 9.84 | Przed cytatem sprawdzane prawo do otwarcia źródła? | ODŁOŻONE | T4 (dziś wszystkie dokumenty dostępne dla wszystkich ról) | Wrócić przed pierwszym dokumentem wewnętrznym. |
| 9.85 | Checkpointy i trace’y: szyfrowanie, dostęp, retencja, maskowanie przed eksportem? | CZĘŚCIOWO | 1.2 (`anonymizer`, `hideInputs`), PA:136 → 11.17 (retencja), T7 (LangSmith 14 dni) | Brak zapisu o szyfrowaniu checkpointów i dostępie do bazy. |
| 9.86 | Wektory, backupy, logi, cache: szyfrowanie, rezydencja, dostęp, audyt odczytów? | CZĘŚCIOWO | T5 (region UE, decyzja otwarta) | Brak polityki backupów i audytu odczytów. |
| 9.87 | Usunięcie danych osoby obejmuje wektory, checkpointy, pamięć, trace’y, backupy? | CZĘŚCIOWO | 7.5 (`DELETE` rozmowy), PA:136 → 11.17 (`purge`), T7 (`erase-user` czeka na dział prawny) | Preferencje i backupy nie są objęte. |
| 9.88 | Polityki retencji dla logów, trace’ów, cache, chunków? | TAK | PA:136 → 11.17 (`docs/DANE-I-RETENCJA.md`), T7 | — |
| 9.89 | U dostawców: brak trenowania, umowa powierzenia, zerowa retencja; wrażliwe lokalnie? | NIE | `grep` „trenowan”, „zero retention”: brak; T11 (model lokalny odrzucony) | PA:28 dodaje OpenRouter jako pośrednika. To kolejny podmiot przetwarzający dane bez umowy powierzenia w planie. |
| 9.90 | Klucze API i wywołania modelu tylko na serwerze? | TAK | PA:32 (klucze w zmiennych serwera), R27 (brak frontendu) | — |
| 9.91 | Uploady: limit, typ, izolowany parser z timeoutem, treść niezaufana? | N/D | 3.2 (tylko `*.md` do 1 MiB z repozytorium przez CLI), R43 | Użytkownik niczego nie wgrywa. |

### Governance i compliance

| # | Pytanie (skrót) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 9.92 | Udokumentowana klasyfikacja ryzyka, w tym wg AI Act? | NIE | `grep` „AI Act”: brak | Przy agencie, który wykonuje zwroty pieniędzy, warto mieć choć krótką notę. |
| 9.93 | Zgodność z RODO: przepływ, podstawy, retencja, prawa osób? | CZĘŚCIOWO | T7 (retencja, prawo do usunięcia), PA:136 → 11.17 | Brak mapy przepływu danych do dostawców i podstaw przetwarzania. |
| 9.94 | Da się odtworzyć decyzję: kto, kiedy, kontekst, wersja modelu? | CZĘŚCIOWO | 7.5 (`approval.decided` z `actorIdHash`), PA:102 → 11.5 (model, prompt, indeks w metadanych biegu) | Trace żyje 14 dni (T7), a audyt jest tylko w logu, bo 10.2 jest pominięte. `requestId` w metadanych (10.7) też pominięte. |
| 9.95 | Zmiana modelu lub providera na produkcji wymaga walidacji i zatwierdzenia? | NIE | PA:39 (drugiego dostawcy nie sprawdzamy), PA:139 (zmiana dostawcy bez przebudowy obrazu) | Zmiana `MODEL` w env omija evale i review. |
| 9.96 | Odpowiedzialność za błędy agenta przypisana konkretnym osobom? | NIE | TO-BE-DISCUSSED, tabela podsumowania (kolumna z rolą decydującą) | Są role (PM, właściciel produktu), nie osoby, i dotyczą decyzji, nie błędów agenta. |

### Podsumowanie sekcji 9

Werdykty (96 pytań):

| Werdykt | Liczba |
|---|---|
| TAK | 32 |
| CZĘŚCIOWO | 34 |
| NIE | 18 |
| ODŁOŻONE | 8 |
| N/D | 4 |

Najważniejsze luki:
1. **9.1, 9.37, 9.56: zwrot działa siedem etapów bez pełnej ochrony.** `request_refund` wchodzi w etapie 8. Klucz API i limity dochodzą w etapie 10, a reguła „zwrot tylko na polecenie pracownika” (11.15, T3) w etapie 15. W tym czasie temat ticketu albo dokument może zlecić automatyczny zwrot do limitu. Poprawka: przenieść część 11.15 o `humanAuthorizedRefund` i `refundNeedsApproval` do etapu 8 PA, a do etapu 10 zostawić MCP.
2. **9.31, 9.19: brak roli `support:agent` (10.3).** Każdy posiadacz klucza API zleca zwrot poniżej limitu. Poprawka: dopisać zadanie 10.3 do etapu 10 PA, obok 7.2.
3. **9.33, 9.94: audyt zwrotów tylko w logu.** Trwały audyt (10.2) jest pominięty, a trace żyje 14 dni. Poprawka: dodać 10.2 do etapu 8 PA, razem ze zwrotem.
4. **9.95, 9.89: zmiana modelu i dostawcy bez bramki i bez umowy.** Zmiana `MODEL` nie wymaga evali, a OpenRouter to dodatkowy podmiot przetwarzający. Poprawka: w etapie 12 PA wymagać `npm run evals` przy zmianie `MODEL*` (opis w RUNBOOK z 11.20). Dodać punkt T o umowach powierzenia i braku trenowania u każdego dostawcy z rejestru `providers.ts`.
5. **9.22, 9.35, 9.65: brak walidacji cytowań i zestawu ataków.** PA nie odsyła do 5.4, 10.6 ani 10.8, a 11.8 z nich korzysta. Poprawka: w etapie 7 PA odesłać do walidacji cytowań z 5.4 i 10.6, a w etapie 15 do 10.8 (przypadki złośliwe i ewaluator `forbidden_tools`).
6. **9.36, 9.92: brak modelu zagrożeń i klasyfikacji ryzyka.** Poprawka: jednostronicowy dokument w etapie 15 PA (agent, narzędzia, skutek manipulacji, operacja bez uprawnień), z odnośnikiem do T3 i T4.

Mocne strony:
- Strukturalna obrona przed injection (11.15, T3): tekst z ticketu ani dokumentu nie zleci zwrotu ani nie zmieni kwoty. Do tego allowlista MCP tylko do odczytu i brak kanału wysyłki (R18, R26).
- Autoryzacja i decyzje o bezpieczeństwie są deterministyczne: `when` w HITL, `canDecide`, limity, reguły domeny. LLM-judge tylko w evalach.
- Izolacja tenantów w SQL i w `thread_id`, PII maskowane przed LangSmith, metryki bez identyfikatorów, retencja opisana w `DANE-I-RETENCJA.md`.

## 10. Produkcja

### Obserwowalność: podejście

| # | Pytanie (skrót) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 10.1 | Monitoring obejmuje wydajność, jakość, koszt, niezawodność? | TAK | PA:128 → 11.3 (latencja, tokeny, koszt, retrieval, structured output); PA:131 → 11.20 | Metryki przychodzą w etapie 17, ale przed wdrożeniem z etapu 18. |
| 10.2 | Spisana lista pytań, na które odpowiadają metryki? | NIE | `grep` w 11.3 i 11.20: brak | T6 definiuje tylko metrykę produktową. |
| 10.3 | Trace’y, metryki, evale i logi połączone wspólnymi ID? | CZĘŚCIOWO | 7.4 (`requestId` w logu), 11.16 (`runId` w odpowiedzi i feedbacku) | `requestId` w metadanych biegu daje 10.7, które PA pomija. Metryki nie mają exemplarów. |
| 10.4 | Span dla węzła, narzędzia, routingu w otwartym standardzie? | CZĘŚCIOWO | PA:84 → 1.2 (LangSmith przez callbacki), 3.1 (`traceable` retrievalu) | Spany są w LangSmith, nie w OpenTelemetry (`grep` „OpenTelemetry”: brak). |
| 10.5 | Logi z powodem wyboru węzła, stanem wejścia, tym, co trafiło do człowieka? | CZĘŚCIOWO | 6.1 (`rationale`, `notes` w stanie), 5.3 (opis zatwierdzenia z kwotą) | Dane są w stanie i w trace, a nie w logach aplikacji. |
| 10.6 | Efekt uboczny logowany przed i po wykonaniu? | CZĘŚCIOWO | 5.1 (`refund.executed` po), 7.5 (`approval.decided`) | Intencja przed wykonaniem jest tylko w checkpoincie (przerwanie HITL) i w trace. |
| 10.7 | Ustalone nazewnictwo i jednostki, kontrolowany koszt monitoringu? | TAK | 11.3 (`METRIC_NAMES`, sekundy, stałe przedziały), etap-11:78 (niska kardynalność) | Test spójności nazw z 11.20 odpada przez decyzję „bez testów”. |

### Logi, etykiety i telemetria

| # | Pytanie (skrót) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 10.8 | Logi strukturalne z ID trace’a, wątku, hashem użytkownika, wersją promptu, kosztem? | CZĘŚCIOWO | 7.4 (log startu i końca: `requestId`, `conversationId`, `durationMs`) | Wersja promptu i koszt są w metadanych biegu i w metrykach, nie w logu. |
| 10.9 | Run otagowany wersją kodu, aplikacji, promptu, modelu, grafu, indeksu, wariantu? | CZĘŚCIOWO | PA:102 → 11.5 (model, prompt, indeks), 11.6 (`metadata.flags`) | Commit w metadanych to 11.23 (odłożone, PA:143). Brak wersji aplikacji i grafu. |
| 10.10 | Wersje porównywalne obok siebie, np. canary? | CZĘŚCIOWO | PA:109 → 11.6 (flagi rolloutu), PA:130 → 11.16 (porównanie wariantów) | Canary wersji aplikacji zależy od T5. |
| 10.11 | Etykiety o małej kardynalności, ID tylko w trace’ach? | TAK | etap-11:78 | — |
| 10.12 | Metryki ze 100% ruchu, sampling zachowuje błędy i negatywny feedback? | TAK | 11.3 (Prometheus z każdego żądania), 1.2 (trace każdego biegu) | Bez samplingu trace’ów. Przy ruchu produkcyjnym to koszt LangSmith do decyzji. |
| 10.13 | PII maskowane przed eksportem telemetrii, telemetria z retencją? | TAK | 1.2 (`anonymizer`), T7 (LangSmith 14 dni), etap-11:78 | Retencja Prometheusa nieustalona. |
| 10.14 | Telemetria w tle w paczkach, dopychana, liczba trace’ów porównywana z żądaniami? | CZĘŚCIOWO | 1.2 (`flush` → `awaitPendingTraceBatches`), T5 (CPU stale przydzielone) | Brak porównania liczby trace’ów z liczbą żądań. |
| 10.15 | Narzut instrumentacji mierzony, handlery lekkie? | CZĘŚCIOWO | 11.3 (`MetricsCallbackHandler` czyści wpisy starsze niż 10 min), 11.11 (zapis zużycia nie blokuje biegu) | Narzut nie jest mierzony. |

### Latencja

| # | Pytanie (skrót) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 10.16 | Latencja w p50, p95, p99, nie średnia? | TAK | 11.3 (histogramy), 11.20 (panele P50 i P95, alert P95) | P99 da się policzyć z tych samych histogramów. |
| 10.17 | Osobno TTFT, czas całkowity, odstępy, zacięcia, rozłączenia, anulowania? | CZĘŚCIOWO | 11.3 (`agent_time_to_first_event_seconds`, `agent_turn_duration_seconds`, wynik `aborted`) | Pierwsze zdarzenie to nie zawsze pierwszy token. Brak odstępów między fragmentami i zacięć. |
| 10.18 | Czas i koszt każdego kroku jako histogram? | CZĘŚCIOWO | 11.3 (`retrieval_duration_seconds`, `llm_call_duration_seconds`) | Brak histogramu narzędzi i kolejki. Koszt jest licznikiem, nie histogramem na krok. |
| 10.19 | Czas backendu oddzielony od zewnętrznego API? | CZĘŚCIOWO | 11.3 (osobno `llm_call_duration_seconds` i czas tury) | Retrieval łączy API embeddingów i bazę w jednym pomiarze. |

### Metryki agenta, RAG i jakości

| # | Pytanie (skrót) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 10.20 | Kroki na run, ścieżki, limity, pętle, rozmiar wyjścia, błędy narzędzi, samonaprawa? | CZĘŚCIOWO | 11.3 (`structured_output_total` z `valid_after_retry`), 11.12 (`modelCalls` w zdarzeniu `usage`) | Brak metryk błędów narzędzi i trafień w limit. Kod `RUN_LIMIT_EXCEEDED` porządkuje 11.1, które PA pomija. |
| 10.21 | Odsetek przerwań HITL, zatwierdzeń bez zmian, edycji, czas oczekiwania? | CZĘŚCIOWO | 11.3 (wynik `approval_required`), 7.5 (audyt z typem decyzji), T6 (metryka kontrolna z audytu) | Brak czasu oczekiwania na człowieka. Typ decyzji jest w logu, nie w metryce. |
| 10.22 | Skuteczność checkpointów, czas recovery, podwójne wykonania? | NIE | `grep` w 11.3: brak | Podwójne wykonania opisuje 11.25 (odłożone). |
| 10.23 | Aktywne runy, kolejka, limity współbieżności? | NIE | 7.4 (`ActiveRuns.size` bez metryki) | — |
| 10.24 | Puste retrievale, odrzucenia rerankera, dryf score’u, cytowania, „nie wiem”? | CZĘŚCIOWO | 11.3 (`retrieval_total{status}`), PA:110 → 11.9 (`rerank_total`), 11.3 (`agent_answers_total{needs_human}`) | Brak rozkładu najwyższego score’u i odsetka odpowiedzi z cytowaniami. |
| 10.25 | Logowany cały przebieg retrievalu z score’ami i wersjami? | CZĘŚCIOWO | 3.1 (`traceable` z `status` i `chunkIds`) | Score’y, filtry i kandydaci nie trafiają do trace, a treść celowo pominięta. |
| 10.26 | Zły JSON, fallbacki, retry na wywołanie, limit kroków, błędy narzędzi? | CZĘŚCIOWO | 11.3 (`structured_output_total`), PA:91 → 11.10 (`circuit_breaker_transitions_total`) | Brak liczników fallbacku, ponowień i błędów narzędzi. |
| 10.27 | Wybór modelu z porównania jakości, latencji, kosztu, stabilności? | NIE | PA:29, PA:39 (bez porównania dostawców) | Evale z etapu 12 pozwalają porównać modele, ale PA tego nie wymaga. |
| 10.28 | Mierzone nieautoryzowane wywołania, naruszenia, injection, próby między tenantami? | CZĘŚCIOWO | 11.8 (`prompt_leak_total`) | Tylko wyciek promptu. |

### Błędy, niezawodność i alerty

| # | Pytanie (skrót) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 10.29 | Błędy według komponentu i przyczyny, w czasie i per wersja, anulowania osobno? | CZĘŚCIOWO | 0.3 (kody `AppError`), 11.3 (`outcome`: `error`, `aborted`) | Metryki nie mają etykiety wersji. Kod błędu nie trafia do etykiety metryki. |
| 10.30 | Alerty progowe na udane runy, błędy narzędzi, retry, wznowienia? | CZĘŚCIOWO | PA:131 → 11.20 (`LlmErrorRateHigh`, `StructuredOutputInvalidHigh`) | Brak alertu na odsetek tur z błędem i na błędy narzędzi. |
| 10.31 | Retry mierzone jako skuteczne, nieskuteczne, nadmiarowe? | NIE | — | `modelRetryMiddleware` nie ma metryk. |
| 10.32 | Błędy, timeouty, zbliżanie do limitów per provider? | CZĘŚCIOWO | PA:128 → 11.3 (etykieta `model`), 11.10 (obwód per model) | Timeouty nie są odróżnione. Brak sygnału zbliżania się do limitów dostawcy. |
| 10.33 | SLO z perspektywy użytkownika i budżet błędów? | ODŁOŻONE | T16 („próg z SLO uzgodnionego z PM-em”) | Budżetu błędów nie ma. |
| 10.34 | Alerty na realną degradację po retry i fallbacku, burn rate? | CZĘŚCIOWO | 11.20 (P95 tury, `CircuitOpened`) | `LlmErrorRateHigh` liczy każdą próbę, także ponowioną. Brak alertu na tempo spalania budżetu błędów. |
| 10.35 | Osobny alert na skok kosztu na request? | TAK | 11.20 (`CostPerTurnHigh`) | — |
| 10.36 | Każdy alert ma runbook? | TAK | 11.20 (`runbook_url` w każdym alercie, `docs/RUNBOOK.md`) | — |

### Metryki biznesowe

| # | Pytanie (skrót) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 10.37 | Sukces runu wynikiem biznesowym; ukończenie, częściowe, porzucenie osobno? | CZĘŚCIOWO | T6 (`outcome="final"` i `needsHuman: false`), 11.3 (`aborted`) | Brak ukończenia częściowego. |
| 10.38 | Rozwiązane sprawy, czas obsługi, przekazania, koszt sprawy, satysfakcja? | CZĘŚCIOWO | 11.3 (`agent_answers_total{needs_human}`), PA:130 → 11.16 (feedback), 11.20 (koszt na turę) | Czas obsługi i rozwiązane sprawy wymagają danych z systemu ticketów (T6). |
| 10.39 | ID runu połączone z feedbackiem i zachowaniem użytkownika? | CZĘŚCIOWO | 11.16 (`runId`, `feedbackToken`) | Decyzje HITL i porzucenia nie są połączone z `runId`. |
| 10.40 | Każda metryka sukcesu ma metrykę równoważącą? | TAK | T6 (odsetek ocen 0 i zwrotów odrzuconych albo poprawionych) | — |

### Wdrożenia, rollback, LLMOps

| # | Pytanie (skrót) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 10.41 | Prompty, modele, embeddingi, chunking, dokumenty wersjonowane jak kod? | TAK | PA:102 → 11.5 (rejestr i `prompts.lock.json`), PA:103 → 11.4 (manifest: model embeddingów, `chunkerId`), T15 (treści w repozytorium) | Model czatu jest w zmiennej środowiskowej poza repozytorium. |
| 10.42 | Modele przypięte do snapshotów, zmiana przechodzi pełną regresję? | NIE | PA:29 (`openai:gpt-4.1-mini`, alias bez daty) | Brak reguły w PA, że zmiana modelu wymaga evali. |
| 10.43 | Wersja usługi wskazuje prompt, model, indeks i zbiór testowy, na którym przeszła? | CZĘŚCIOWO | 11.5 (`datasetSha256` w metadanych eksperymentu) | Wiązania wydania z eksperymentem nie ma. Obraz z 11.21 nie niesie tych wersji. |
| 10.44 | Rollback cofa razem kod, prompt i wskaźnik indeksu? | CZĘŚCIOWO | 11.20 (runbook: `git revert` promptu, powrót `INDEX_VERSION`) | `INDEX_VERSION` to osobna zmienna, cofana ręcznie. |
| 10.45 | Zmiany na mały procent ruchu przez flagi lub canary? | CZĘŚCIOWO | PA:109–110 → 11.6, 11.9 (`RETRIEVAL_HYBRID_PERCENT`, `RERANK_PERCENT`) | Flagi dotyczą retrievalu. Zmiana promptu i modelu nie ma rolloutu. Canary wdrożeń zależy od T5. |
| 10.46 | Automatyczne cofnięcie przy złym JSON, skoku p95 lub kosztu? | NIE | `grep` w 11.20, 11.21: brak | — |
| 10.47 | Przebudowa indeksu jako pipeline z obsługą limitów i awarii? | ODŁOŻONE | T15 (job po zmianie treści, czeka na T5) | `ingest` jest idempotentny (3.2), ale uruchamiany ręcznie. |
| 10.48 | Runbook: wzrost błędów, cofnięcie promptu lub indeksu, model zapasowy? | TAK | PA:131 → 11.20 (`docs/RUNBOOK.md`), PA:91 → 11.10 (przełączenie na model zapasowy) | — |
| 10.49 | Długie runy w osobnej puli workerów? | ODŁOŻONE | R39 (agent w tle odrzucony), 7.4 (`RUN_TIMEOUT_MS`) | Tury są krótkie i synchroniczne. |
| 10.50 | Schemat checkpointera inicjalizowany w CI/CD, nie przy starcie? | TAK | 4.1 (`db:setup` osobnym skryptem), PA:137 → 11.21 (`npm run db:setup` w jobie), T5 (migracje jako Cloud Run Jobs) | — |

### Infrastruktura modeli

| # | Pytanie (skrót) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 10.51 | Batching i KV cache dobrane z pomiaru przy własnej inferencji? | N/D | T11 (bez modelu lokalnego) | Ollama w PA:37 służy tylko do pracy lokalnej. |
| 10.52 | Kwantyzacja modelu lokalnego z pomiaru jakości i pamięci? | N/D | T11 | — |
| 10.53 | Limity VRAM i kontrola współdzielenia GPU? | N/D | T11 | — |
| 10.54 | Przepustowość tokenów, TTFT, latencja między tokenami, zasoby przy własnej inferencji? | N/D | T11 | — |

### Podsumowanie sekcji 10

Werdykty (54 pytania):

| Werdykt | Liczba |
|---|---|
| TAK | 12 |
| CZĘŚCIOWO | 28 |
| NIE | 7 |
| ODŁOŻONE | 3 |
| N/D | 4 |

Najważniejsze luki:
1. **10.42, 10.27, 9.95: zmiana modelu bez regresji.** Model to alias, a zmiana `MODEL` w env nie przechodzi evali. Poprawka: w etapie 12 PA reguła „zmiana `MODEL*` = `npm run evals` i porównanie eksperymentów” (wzór: zasada budżetu kontekstu z 11.12). W etapie 2 PA przypiąć model z datą tam, gdzie dostawca ją daje.
2. **10.3, 10.9: brak wspólnych ID i wersji.** `requestId` w metadanych (10.7) i commit w metadanych (11.23) są poza PA. Poprawka: dodać 10.7 do etapu 13 PA, obok 11.5. Z 11.23 wziąć tylko `gitSha` w metadanych.
3. **10.20, 10.26, 10.31: brak metryk ponowień, fallbacku i błędów narzędzi.** Poprawka: w etapie 17 PA rozszerzyć 11.3 o `MetricEvent` dla `tool_call` (wynik) i `model_fallback`, a w 11.20 dodać alert na odsetek tur z `outcome="error"`.
4. **10.46, 10.45: brak automatycznego cofnięcia i canary dla promptu i modelu.** Poprawka: decyzja T5 przed etapem 18. Do tego czasu w RUNBOOK (11.20) ręczna procedura z progami z T16.
5. **10.22, 10.23: brak metryk checkpointów i aktywnych biegów.** Poprawka: w etapie 17 PA wystawić `ActiveRuns.size` (7.4) jako gauge i zliczać `THREAD_BUSY`.
6. **Zależności ukryte:** 7.3 i 7.4 korzystają z `ThreadLease` i `IdempotencyStore` z 4.3, którego PA nie robi. Bez lease dwa żądania w tej samej rozmowie mieszają checkpoint (Review Focus 1). Poprawka: dodać 4.3 do etapu 6 PA, razem z `PostgresSaver`.

Mocne strony:
- Komplet metryk technicznych z małą kardynalnością, koszt z `usage_metadata` i alerty z runbookiem dla każdego alertu (11.3, 11.20).
- Wersjonowanie promptów z plikiem blokady i wersji indeksu z bramką `/v1/ready` (11.4, 11.5).
- Metryka produktowa z metrykami równoważącymi (T6) i feedback powiązany z `runId` (11.16).
## 11. Koszty

### Koszt sukcesu i ekonomia

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 11.1 | Mierzony koszt poprawnej odpowiedzi; model najtańszy spełniający próg? | NIE | PA:128,131 → zad. 11.3, 11.20 (`CostPerTurnHigh`: koszt na turę) | Koszt na turę, nie na sukces. Nie łączy się go z `needs_human` (T6) ani z wynikiem evali. Wyboru modelu według progu brak. |
| 11.2 | Kroki przejrzane pod kątem zastąpienia LLM-a kodem? | TAK | REJECTED R6, R14, R17, R20, R33, R34, R44; zad. 5.3 (`when` w HITL deterministyczny) | Przegląd udokumentowany w `REJECTED.md`, nie w PA. |
| 11.3 | Prognoza kosztu przy 2×, 5×, 10× ruchu, per tenant? | NIE | szukano „prognoz” w PA, planie i TBD | — |
| 11.4 | Decyzje o modelu ważą koszt, jakość, latencję i koszt błędu? | CZĘŚCIOWO | PA:110 → zad. 11.9 (jakość + P95); T11 | Dotyczy funkcji retrievalu. Sam wybór `MODEL` nie ma kryteriów. |
| 11.5 | Każda optymalizacja ma dane: niższy koszt sukcesu przy tym samym success rate? | CZĘŚCIOWO | PA:129 → zad. 11.12 (przed i po: progi jakości i średnie `inputTokens`, etap-11:1020) | Reguła tylko dla budżetu kontekstu. |

### Pomiar i atrybucja

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 11.6 | Tokeny przeliczane na koszt od pierwszego wywołania? | CZĘŚCIOWO | PA:128 → zad. 11.3 (`estimateCostUsd`, `llm_cost_usd_total`) | Za późno: model działa od etapu 3 (PA:43), koszt jest liczony od etapu 17. LangSmith (etap 10) pokazuje koszt tylko dla znanych mu modeli. |
| 11.7 | Koszt rozbity per węzeł, agent, funkcja, tenant, użytkownik? | CZĘŚCIOWO | zad. 11.3 (etykieta tylko `model`); PA:92 → zad. 11.11 (`usage_daily` per tenant, w tokenach); zad. 11.16 (metadane `tenantId`, `userIdHash`) | Etykiety tenantów świadomie poza Prometheusem (etap-11, ograniczenia globalne). Brak rozbicia per węzeł i funkcja w dolarach. |
| 11.8 | Koszt per węzeł widoczny w trakcie runu? | CZĘŚCIOWO | PA:129 → zad. 11.12 (zdarzenie `usage` na końcu tury) | Tokeny na turę, nie dolary na węzeł. |
| 11.9 | Tokeny (cache, reasoning) z odpowiedzi providera, też w streamingu, zgodne z dashboardem? | CZĘŚCIOWO | PA:35 (`usage_metadata`); ustalenie 35 (`streamUsage` domyślnie w OpenAI) | Brak tokenów rozumowania i zapisu do cache. Brak uzgodnienia z panelem dostawcy. Dla Anthropic i OpenRouter strumieniowego `usage` nie sprawdzono. |
| 11.10 | Wykrywane wywołania z niemal tym samym kontekstem? | NIE | szukano w zad. 11.3, 11.12 | — |
| 11.11 | Limity w dolarach; cennik w wersjonowanej tabeli z datą? | CZĘŚCIOWO | zad. 11.3 (`ModelPriceTable { asOf, source }` w kodzie, etap-11:344); zad. 11.11 (limity w tokenach) | Cennik w gicie z datą, ale bez regionu i trybu. Limity w tokenach, nie w dolarach. |
| 11.12 | Koszt obejmuje embeddingi, reranker, narzędzia, infrastrukturę, nieudane próby? | NIE | zad. 11.3: „wywołań embeddingów nie liczy” (etap-11:352); `handleLLMError` → zera | Liczy tylko tokeny LLM (w tym rerank przez `utility`). |
| 11.13 | Brak danych o zużyciu to błąd, nie zero? | CZĘŚCIOWO | PA:35 („brak `cache_read` to 0”); zad. 11.3 („brak danych → zera”, etap-11:349); `llm_price_missing_total` + `PriceTableMissingModel` | Brak ceny jest wykrywany. Brak `usage_metadata` liczy się jako zero, np. u dostawcy bez `usage` w strumieniu. |
| 11.14 | Koszty liczy jeden centralny mechanizm? | CZĘŚCIOWO | zad. 11.3 (`MetricsCallbackHandler`), zad. 11.11 (`UsageRecorderCallbackHandler`, `RunTokenBudget`), zad. 11.12 (`collectTurnUsage`) | Cztery miejsca czytają `usage_metadata` osobno. Dolary liczy jedno (`estimateCostUsd`). |
| 11.15 | Alerty na wzrost kosztu per run względem baseline'u, z wersją promptu i modelu? | CZĘŚCIOWO | PA:131 → zad. 11.20 (`CostPerTurnHigh` > 0,05 USD); T16 | Stały próg, nie baseline. Korelacja z wersją promptu tylko ręcznie w LangSmith (zad. 11.5). |

### Dobór modeli

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 11.16 | Routing, klasyfikacja, przepisywanie, ocena trafności na tanich modelach? | NIE | etap-01:104 (`utility` = `env.MODEL`); etap-06:37 (triage na `utility`); zad. 11.9 (rerank na `utility`) | Tylko `SUMMARY_MODEL` można ustawić osobno (PA:29). Multi-query, klasyfikacja i rerank idą na modelu głównym. |
| 11.17 | Eskalacja do droższego modelu według walidatora, z limitem? | ODŁOŻONE | REJECTED R17 | `FALLBACK_MODEL` służy awarii, nie jakości. |
| 11.18 | Policzony próg opłacalności routera? | N/D | REJECTED R17 (brak routera) | — |
| 11.19 | Modele rozumujące tylko do złożonych zadań, budżet z evali? | NIE | szukano „reasoning”, „rozumując” | `MODEL` może wskazać model rozumujący (PA:29), a plan nie ustawia poziomu ani budżetu rozumowania. |
| 11.20 | Decyzja lokalny a API na pełnym koszcie posiadania? | ODŁOŻONE | T11 | Decyzja oparta na jakości wywołań narzędzi, nie na TCO. |
| 11.21 | Przy skali drogie powtarzalne węzły na mały model lokalny? | N/D | T11; brak ruchu produkcyjnego | — |
| 11.22 | Przy danych wrażliwych prywatność przed kosztem? | CZĘŚCIOWO | PA:86 → zad. 5.3 (PII przed modelem); PA:84 → zad. 1.2 (anonimizacja trace); T11 („Wrócić, gdy dane nie mogą opuścić firmy”); T5 (region UE) | Reguła jest warunkowa. Brak klasyfikacji danych. |
| 11.23 | Oceniono destylację lub fine-tuning dla dużego wolumenu? | ODŁOŻONE | REJECTED R2 | — |
| 11.24 | Cenniki i daty wycofań śledzone; zamiana modelu to konfiguracja z evalami? | CZĘŚCIOWO | PA:26-29 (model z konfiguracji); zad. 11.3 (`asOf`); PA:137 → zad. 11.21 (Dependabot) | Dat wycofania modeli brak. Zamiana bez evali (PA:39, zob. 8.46). |

### Wywołania, tokeny i kontekst

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 11.25 | Liczba wywołań LLM na run przejrzana pod kątem redukcji? | TAK | REJECTED R6, R14, R20, R33, R44; zad. 11.9 i 11.13 (koszt wywołań w ADR) | — |
| 11.26 | Proste zapytania omijają drogie węzły; znany najdroższy węzeł i ścieżka? | NIE | zad. 11.3 (metryki per model, nie per węzeł) | Guardrail kończy pustą wiadomość bez modelu (zad. 5.3), ale analizy ścieżek brak. |
| 11.27 | Historia przycinana, wyniki narzędzi streszczane, kroki limitowane: płaski koszt tury? | CZĘŚCIOWO | PA:86 → zad. 5.3 (`summarizationMiddleware`, `trimMessages` 12000, `modelRunLimit: 8`); PA:129 → zad. 11.12 (`RETRIEVAL_MAX_CONTEXT_TOKENS`) | Za późno: pamięć od etapu 6 (PA:60), przycinanie od etapu 10. Bez zad. 11.1 przekroczony limit blokuje kolejne biegi rozmowy (ustalenie 30). |
| 11.28 | Osobne budżety tokenów: planowanie, odpowiedź, RAG, iteracja, workflow? | CZĘŚCIOWO | zad. 11.12 (RAG), zad. 5.3 (historia), PA:92 → zad. 11.11 (bieg, dzień tenanta) | Brak budżetu odpowiedzi. Triage i subagent nie mają budżetu biegu. |
| 11.29 | Każdy węzeł ma limit długości wyjścia i zwraca tylko potrzebne pola? | CZĘŚCIOWO | zad. 5.4, 6.1 (schematy structured output) | Brak `maxTokens` wyjścia w `createChatModel` (zad. 1.1). |
| 11.30 | Każdy krok ma 1–4 potrzebne narzędzia ze zwięzłymi opisami? | CZĘŚCIOWO | PA:48, 67, 72, 121, 123; REJECTED R21 | Agent ma 4 narzędzia, `support_answer` i narzędzia MCP z allowlisty. R21 uzasadnia jedną listę. |
| 11.31 | Koszt zewnętrznych API narzędzi liczony i limitowany? | CZĘŚCIOWO | PA:86 → zad. 5.3 (`toolRunLimit: 12`); PA:123 → zad. 11.15 (limit czasu MCP) | Liczba wywołań ograniczona, koszt nie liczony. |
| 11.32 | Skracanie promptu mierzone wpływem na retry i błędy? | NIE | szukano w zad. 11.5, 11.12 | — |
| 11.33 | Natywny structured output; błędy pola naprawiane punktowo? | ODŁOŻONE | PA:34 (`toolStrategy`); REJECTED R52 | Świadomie: niezależność od dostawcy. Przy błędzie ponawiane jest całe wywołanie (ustalenie 33). |
| 11.34 | Tokeny nieudanych prób liczone osobno per krok? | NIE | zad. 11.3 (`handleLLMError` → zera; `valid_after_retry` bez tokenów) | — |
| 11.35 | Retry i timeouty per węzeł, w budżecie, ochrona przed retry storm? | CZĘŚCIOWO | PA:86 → zad. 5.3 (`modelRetryMiddleware` z backoffem); zad. 1.1 (timeout); PA:91 → zad. 11.10 (circuit breaker) | OpenRouter bez timeoutu (ustalenie 53). Ponowienia nie wchodzą w budżet. Circuit breaker dopiero w etapie 11, po ponowieniach z etapu 10. |
| 11.36 | `top_k` wybrane po sprawdzeniu recall i poprawności? | NIE | etap-00:129 (`RETRIEVAL_TOP_K` = 5); REJECTED R55 | Budżet kontekstu ma regułę przed i po (zad. 11.12), `top_k` nie ma. |
| 11.37 | W fan-oucie gałęzie z fragmentem i tańszym modelem, drogi tylko agregacja? | N/D | brak fan-outu z LLM w gałęziach (multi-query to wyszukiwania) | Subagent (zad. 11.13) działa sekwencyjnie na `utility`. |
| 11.38 | Obrazy tylko gdy trzeba, w niższej rozdzielczości? | N/D | brak multimodalności (REJECTED R43) | — |
| 11.39 | Rozmiar, częstotliwość, retencja i koszt checkpointów kontrolowane? | CZĘŚCIOWO | PA:136 → zad. 11.17 (retencja rozmów); zad. 5.3 (podsumowanie skraca stan) | Brak pomiaru rozmiaru i kosztu checkpointów. |

### Cache

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 11.40 | Stała część promptu na początku, zmienna na końcu, stała kolejność narzędzi? | TAK | PA:129 → zad. 11.12 („Wspólny początek promptu”, etap-11:1018); REJECTED R59 | Reguła powołuje się na zad. 10.7 (stała lista narzędzi), którego PA nie bierze. |
| 11.41 | Cache'owane tylko prefiksy czytane wielokrotnie przed wygaśnięciem? | NIE | PA:36 (prompty bez funkcji jednego dostawcy) | Plan polega na automatycznym buforze OpenAI. Anthropic bez `cache_control` nic nie buforuje. |
| 11.42 | Zapisy i odczyty cache przy każdym wywołaniu, alert na spadek hit rate? | CZĘŚCIOWO | zad. 11.3 (`llm_tokens_total{kind="cache_read"}`); zad. 11.20 (panel udziału `cache_read`) | Brak zapisów do cache i alertu po deployu. |
| 11.43 | Skuteczność cache oceniana kosztem zadania, nie hit rate? | CZĘŚCIOWO | zad. 11.3 (wzór kosztu z ceną `cachedInput`); zad. 11.20 (koszt na turę) | Dane są, oceny brak. |
| 11.44 | Cache dokładny z wersją promptu i indeksu w kluczu; embeddingi w cache? | ODŁOŻONE | REJECTED R4, R5; PA:66 → zad. 3.2 (ingestion osadza tylko nowe fragmenty) | — |
| 11.45 | Semantic cache tylko publiczny albo z tenantem i uprawnieniami w kluczu? | N/D | REJECTED R4 (brak cache odpowiedzi) | — |

### Budżety, limity i tryby

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 11.46 | Budżety per run, użytkownik, tenant, funkcja, plan; osobny limit krytycznych? | CZĘŚCIOWO | PA:92 → zad. 11.11 (bieg, dzień tenanta); PA:86 → zad. 5.3 (`refundRunLimit: 1`); PA:85 → zad. 10.4 | Brak budżetu na użytkownika, funkcję i plan. Budżet tenanta domyślnie wyłączony (`0`). |
| 11.47 | Osobne klucze per środowisko z limitami wydatków? | NIE | PA:32 (klucze per dostawca, nie per środowisko) | — |
| 11.48 | Budżet sprawdzany przed każdym wywołaniem; przekroczenie przerywa albo degraduje? | CZĘŚCIOWO | zad. 11.11 (`beforeModel` + `jumpTo: "end"`, `needsHuman: true`) | Tylko agent obsługi. Triage i subagent bez budżetu. Limit dzienny miękki (etap-11:955). |
| 11.49 | Limity odporne na prompt; rate limit per użytkownik i tenant; koszt p99? | CZĘŚCIOWO | PA:85 → zad. 10.4 (per użytkownik); zad. 11.11 (limity w kodzie); T16 (budżety = 2× P99 po 2 tygodniach) | Brak limitu żądań per tenant. P99 kosztu dopiero po ruchu. |
| 11.50 | Zadania offline przez tańsze API wsadowe? | NIE | szukano „batch”, „wsadow” | Evale i sędzia idą przez zwykłe API. |
| 11.51 | Koszty developmentu (evale, sędziowie, CI) śledzone osobno? | CZĘŚCIOWO | zad. 11.11 (biegi evali z `tenantId`, etap-11:950) | Tokeny evali trafiają do `usage_daily` jako tenant `eval`. Sędzia i CI bez rozliczenia. |
| 11.52 | Testy na fałszywych modelach; limity kosztów eksperymentów? | ODŁOŻONE | PA:9 (bez testów); PA:37 (Ollama do pracy bez kosztów) | Evale na żywym modelu bez limitu wydatków. |

### Podsumowanie sekcji 11

Werdykty (52 pytania): TAK 3, CZĘŚCIOWO 25, NIE 13, ODŁOŻONE 6, N/D 5.

Najważniejsze luki:
1. **11.6, 11.27: koszt i ochrona przychodzą za późno.** Model działa od etapu 3, pamięć od etapu 6, limity od etapu 10, budżety od etapu 11, a koszt w dolarach od etapu 17. Ryzyko: przez 14 etapów nikt nie widzi kosztu na turę. Poprawka: przenieść z zad. 11.3 sam `estimateCostUsd` z tabelą cen i log kosztu tury do etapu 3 PA. Prometheus może zostać w etapie 17.
2. **11.16: wszystkie pomocnicze wywołania na modelu głównym.** Multi-query, klasyfikacja triage, rerank i subagent używają `utility` = `MODEL` (etap-01:104). Poprawka: w etapie 2 PA dodać `UTILITY_MODEL` w formacie `<dostawca>:<model>`, z pustą wartością = `MODEL`, tak jak `SUMMARY_MODEL`.
3. **11.1, 11.15: brak kosztu sukcesu i progu względem baseline'u.** `CostPerTurnHigh` liczy koszt na turę ze stałym progiem. Poprawka: w zad. 11.20 (etap 17) dodać panel „koszt na odpowiedź bez eskalacji”: `llm_cost_usd_total` przez `agent_answers_total{needs_human="false"}`. Raport z `npm run evals` (etap 12) powinien podawać koszt przebiegu.
4. **11.12, 11.13: niepełny i zawyżony obraz kosztu.** Embeddingi nie są liczone. Brak `usage_metadata` daje zero zamiast błędu. Poprawka: w zad. 11.3 osobny licznik `llm_usage_missing_total` (wzór jak `llm_price_missing_total`) i koszt embeddingów z `handleEmbeddingEnd` albo z liczby fragmentów przy ingestion.
5. **11.41, 11.9: cache promptu zależy od dostawcy.** PA:36 zakazuje funkcji jednego dostawcy, więc przy `anthropic:*` bufor promptu nie działa, a zapisy do cache nie są liczone. Poprawka: w etapie 2 PA zapisać to jako znane ograniczenie albo dodać `cache_control` w `src/models/` za flagą dostawcy, poza resztą kodu.
6. **11.27, 11.48: limit wywołań bez zad. 11.1.** Etap 10 PA włącza `modelCallLimitMiddleware` z `exitBehavior: "end"`. Licznik zostaje w checkpoincie i blokuje kolejne biegi rozmowy (ustalenie 30). Zad. 11.11 zakłada kolejność stosu z zad. 11.1. Poprawka: zad. 11.1 do etapu 10 PA.

Mocne strony:
- Twardy budżet tokenów biegu sprawdzany przed wywołaniem modelu, z łagodnym zakończeniem przez `needsHuman` (zad. 11.11).
- Cennik jako dane z `asOf` i `source`, alert na model spoza cennika (zad. 11.3, 11.20).
- Udokumentowane odrzucenie dodatkowych wywołań LLM (HyDE, refleksja, głosowanie, rewrite, router) z warunkami powrotu (REJECTED R6, R14, R17, R20, R33, R44).
## 12. Warsztat inżyniera

### Inżynieria kodu

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 12.1 | Typy, walidacja na granicach, osobne moduły domeny, wyszukiwania i HTTP? | TAK | PA:12 (granice), PA:21 (`loadEnv`), `tsconfig.json` (`strict`), 5.2 (schematy Zod narzędzi) | — |
| 12.2 | Historia z małych, łatwych do recenzji PR-ów? | CZĘŚCIOWO | PA:14 („jeden etap to jeden commit albo kilka małych”) | Małe commity, ale bez PR: commity idą prosto na `main`. Etapy 10, 14, 16 i 17 łączą po 3–4 zadania, więc „jeden commit na etap” byłby duży. Przegląd przez `/10x-impl-review` po fakcie. |
| 12.3 | Jedna wersja pakietu bazowego frameworka, aktualizacje razem? | TAK | PA:13; `package.json` (wersje dokładne); `npm ls @langchain/core` → tylko 1.5.2 (deduped); README planu: „wersje podbite 2026-12-03” | Brak `overrides` pilnującego jednej wersji przy następnej aktualizacji. |
| 12.4 | Design doc z kosztem, latencją, alternatywami, planem evalu i rolloutu? | CZĘŚCIOWO | T12 (`context/changes/` z 10x); ADR 0005/0006 (11.6, 11.9: pomiar, koszt, P95, flaga) | Dla retrievalu tak. PA nie szacuje kosztu ani latencji etapów; etapy 8, 11 i 16 nie mają planu rolloutu. |

### Ekosystem JS/TS

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 12.5 | Kod serwera oddzielony od klienta, ciężkie pakiety nie na edge? | N/D | PA:16-22 | Tylko backend NestJS, brak klienta i edge. |
| 12.6 | Stan poza pamięcią instancji serverless? | TAK | PA:61 → 4.1 (checkpointer w Postgresie); PA:85 → 10.4 (`rate_limits` w Postgresie); PA:92 → 11.11 (`usage_daily`) | Circuit breaker 11.10 świadomie per instancja. `MemorySaver` (PA:60) i tickety w pamięci (PA:48) to kroki przejściowe; tickety demo zostają domyślne w `createCore` (4.2). |
| 12.7 | Ścisłe typy stanu, dokumentów, metadanych i wyników retrievalu, bez `any`? | TAK | `biome.json` (`noExplicitAny: error`); `tsconfig.json` (`strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`); 3.1 (`ScoredChunk`, `RetrievalResult`) | Dodatkowe opcje z 11.27 odłożone (PA:143). |
| 12.8 | Walidacja schematem odpowiedzi modeli, metadanych, wejścia i wyników narzędzi? | CZĘŚCIOWO | PA:34 (`toolStrategy`), 5.2 (`ToolContextSchema.parse`, schematy argumentów), 3.1 (schemat multi-query), 11.9 (`RerankSchema`) | Metadane dokumentów bez schematu (R43). Wiersze z bazy bez walidacji. |
| 12.9 | Ciężkie obliczenia (trening, lokalne rerankery, redakcja) poza procesem? | TAK | 11.9 (rerank przez API modelu); R2 (bez treningu); 1.2 (redakcja regexami, lekka) | — |
| 12.10 | Kontekst requestu nigdy w zmiennych globalnych? | TAK | 5.2 (`runtime.context` przez `contextSchema`); `zasady.md` (konfiguracja wywołania per bieg); 11.11 (mapa po `runId`) | Brak jawnej reguły w PA, ale żadne zadanie nie trzyma kontekstu globalnie. |
| 12.11 | Pule połączeń, klienci HTTP i timeouty zarządzane jawnie? | CZĘŚCIOWO | 4.1 (pula `max 10`, zamykanie w `close()`); 1.1 (`MODEL_TIMEOUT_MS`); 7.4 (`RUN_TIMEOUT_MS`); 11.15 (`MCP_TOOL_TIMEOUT_MS`) | `statement_timeout` w 11.27, odłożonym. OpenRouter bez timeoutu modelu (ustalenie 53), więc przy dostawcy `openrouter` ogranicza tylko `RUN_TIMEOUT_MS`. |

### Umiejętności nietechniczne

| # | Pytanie (skrót do ~12 słów) | Werdykt | Dowód | Uwaga |
|---|---|---|---|---|
| 12.12 | Spisana metryka biznesowa, koszt błędu i właściciel decyzji agenta? | CZĘŚCIOWO | T6 (metryka: tury bez eskalacji, właściciel PM); PA:128 → 11.3 | Metryka czeka na decyzję i pomiar bazowy. Kosztu błędu (np. zwrotu bez podstawy) nikt nie spisał. T6 zakłada `needsHuman` z 10.6, którego nie ma w PA. |

### Podsumowanie sekcji 12

Werdykty (12 pytań): TAK 6, CZĘŚCIOWO 5, NIE 0, ODŁOŻONE 0, N/D 1.

Najważniejsze luki:
1. **12.11: timeouty niepełne.** Brak `statement_timeout` (11.27 w „Dalej”) i timeoutu modelu OpenRoutera. Zawieszone zapytanie do pgvector trzyma bieg do `RUN_TIMEOUT_MS`. Poprawka: przenieść z 11.27 tylko `DB_STATEMENT_TIMEOUT_MS` do etapu 6 PA (razem z pulą z 4.1).
2. **12.12: metryka produktowa zależy od zadania spoza PA.** T6 liczy tury z `needsHuman: false`, a `needsHuman` przy niezweryfikowanych cytowaniach daje 10.6. Poprawka: dopisać 10.6 do etapu 7 PA (por. luka 3 w sekcji 7) i dodać do T6 koszt błędu (zła odpowiedź, zwrot bez podstawy).
3. **12.2: brak recenzji przed wejściem na `main`.** Poprawka: w PA:14 zmienić regułę na „jeden commit na zadanie planu głównego” (jak w `zasady.md`), a `/10x-impl-review` uruchamiać po każdym etapie, nie po kilku.
4. **12.4: PA bez kosztu i latencji etapów.** Poprawka: przy etapach 8, 11, 14 i 16 dopisać szacunek dodatkowych wywołań modelu na turę (rerank +1, subagent do 4) i warunek włączenia.

Mocne strony:
- Ścisły TypeScript i Biome z `noExplicitAny` jako błędem. Jedna wersja `@langchain/core` w drzewie zależności, wszystkie wersje przypięte dokładnie.
- Stan współdzielony w Postgresie (checkpointer, limity, budżety), więc aplikacja skaluje się poziomo.
- Kontekst requestu płynie przez `contextSchema` i konfigurację biegu, nie przez zmienne globalne.
