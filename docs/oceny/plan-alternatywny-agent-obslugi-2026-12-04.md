---
agent: agent obsługi zgłoszeń (support agent + graf triage) według planu alternatywnego
sources: [docs/PLAN-ALTERNATYWNY.md, docs/plan-implementacji/ (zadania wskazane w planie alternatywnym), CLAUDE.md, docs/oceny/PLAN-ALTERNATYWNY-OCENA.md]
material: [description]
risk_class: high
date: 2026-12-04
skill: mz-agent-eval
---

# Ocena agenta: agent obsługi zgłoszeń według planu alternatywnego

Plan alternatywny buduje tego samego agenta co plan główny, ale w innej kolejności: najpierw NestJS, potem agent krok po kroku, bez testów. Szczegóły bierze z zadań planu głównego, więc dowody wskazują wiersz planu alternatywnego (`PA:<wiersz>`) i zadanie planu głównego. Ocena dotyczy stanu po etapie 18. Okna między etapami, w których działa już zwrot, a brakuje ochrony, opisuję w uwagach, bo każdy etap kończy się działającą aplikacją (`PA:10`).

Raport leży w `docs/oceny/` na prośbę użytkownika. Wcześniejsza ocena według banku reguł `mz-agent-idea-bank` leży obok (`PLAN-ALTERNATYWNY-OCENA.md`). Ta ocena jest od niej niezależna; zbieżne wnioski zaznaczam w poprawkach.

## Profil

| Pole | Wartość | Źródło |
| --- | --- | --- |
| Rola i użytkownik | Asystent pracownika obsługi zgłoszeń, graf triage ticketów | `PA:46-50`, `PA:76-80`; decyzja z zadania 10.3 nie jest w planie |
| Użytkownicy i dane | Wielu użytkowników i tenantów; tożsamość dopiero od etapu 10 | `PA:85` |
| Domena | Obsługa klienta: zwroty, baza wiedzy | `PA:64-74` |
| Narzędzia / integracje | `get_ticket` (etap 4), `search_knowledge_base` (7), `request_refund` (8), subagent badawczy, serwer i klient MCP (16) | `PA:48`, `PA:67`, `PA:72`, `PA:121-123` |
| Tryb | zapis: zwroty, preferencje | `PA:72` |
| Akcje nieodwracalne | zwrot pieniędzy | `PA:72-74` |
| Pętla czy workflow | Agent ReAct (`createAgent`), graf triage, workflow zwrotu (zadanie 5.1) | `PA:48`, `PA:78`, `PA:72` |
| Pojedynczy / multi-agent | Agent główny i subagent jako narzędzie | `PA:121` |
| Pamięć i RAG | `MemorySaver`, potem `PostgresSaver`; pgvector, hybryda, rerank | `PA:60-61`, `PA:66`, `PA:108-110` |
| Kanał i długość tury | API z SSE od etapu 5; tury od kilku do kilkudziesięciu sekund | `PA:54-55` |
| Języki | polski i angielski (z zadania 5.3) | `PA:72` |
| Klasa ryzyka | high — zwroty pieniędzy, część bez zatwierdzenia, od etapu 8 | `PA:72-74` |

Ograniczenia materiału: plan alternatywny ma 143 wiersze i odsyła do zadań planu głównego. Gdy zadania nie ma ani w etapach, ani w „Dalej” (`PA:141-143`), uznaję, że plan go nie robi. Takie zadania to 1.3 (już zrobione w repozytorium), 4.3, 5.4, 6.2, 8.3, 10.1, 10.2, 10.3, 10.5–10.8, 11.1 i 11.2. Zadania 11.18, 11.19 i 11.23–11.27 są odłożone do „Dalej”.

## Scorecard

| ID | Check | Verdict | Dowód | Uwaga |
| --- | --- | --- | --- | --- |
| S1 | Czy agent jest potrzebny | PASS | `PA:48`, `PA:78`, `PA:138` (11.22, mapa wzorców) | Ten sam podział co w planie głównym. |
| S2 | Podział ról | PASS | `PA:121` (11.13) | Subagent z samym wyszukiwaniem. |
| S3 | Klasa modelu a koszt błędu | PARTIAL | `PA:29`, `PA:39` | Model wybiera konfiguracja; drugiego dostawcy nikt nie sprawdza. Brak routera. |
| S4 | Uzasadnienie hostingu | UNKNOWN | brak w materiale | |
| A1 | Opisy narzędzi z przykładami | PARTIAL | `PA:48` „tool() ze schematem Zod”, zadanie 5.2 | Schematy z 5.2, bez przykładów wywołań. Etap 4 robi narzędzie „w uproszczeniu”. |
| A2 | Stan jako uchwyty | PASS | `PA:60`, `PA:73` | `thread_id` z rozmowy, wznowienie po identyfikatorze przerwania. |
| A3 | Integracje za MCP | PASS | `PA:122-123` | |
| A4 | Limit pętli i warunek stopu | PARTIAL | `PA:86` (5.3 w etapie 10); 11.1 nie ma w planie | Limity wywołań wchodzą w etapie 10, a narzędzia działają od etapu 4 (do tego czasu tylko domyślny `recursionLimit` LangGraph; `zasady.md` wymaga jawnego). Bez zadania 11.1 limit z `exitBehavior: "end"` zostawia licznik w checkpoincie: następna wiadomość w rozmowie kończy się od razu, a angielski komunikat „Model call limits exceeded…” trafia do pracownika jako odpowiedź (ustalenia 30–31). Brak licznika kolejnych błędów narzędzia. |
| A5 | Mały zestaw narzędzi | PASS | `PA:48`, `PA:67`, `PA:72` | |
| A6 | Małe narzędzia | PASS | j.w. | |
| A7 | Kroki nieodwracalne nie do pominięcia | PARTIAL | `PA:72-74`, `PA:85` | Przerwanie HITL jest przejściem w grafie od etapu 8. Kto zatwierdza, wiadomo dopiero od etapu 10 (7.2). Sprawdzenia roli w kodzie narzędzia (10.3) nie ma w planie. |
| A8 | Szybka pierwsza odpowiedź (chat) | PARTIAL | `PA:54`, `PA:129` | Zdarzenia SSE od etapu 5; treść odpowiedzi przychodzi dopiero w `final` (jak w planie głównym). Plan nie nazywa tego problemem. |
| C1 | Higiena kontekstu | PASS | `PA:86` (5.3), `PA:129` (11.12) | Stan końcowy jak w planie głównym. W etapach 6–9 historia rośnie bez przycinania. |
| C2 | Cache promptu | PARTIAL | `PA:35` „brak `cache_read` to 0” | Brak `cache_control` dla Anthropic. |
| C3 | Budżet tokenów | PASS | `PA:92` (11.11) | Od etapu 11. |
| C4 | Routing tani/silny | PARTIAL | `PA:29` | Jak w planie głównym. |
| C5 | Precyzyjny retrieval | PASS | `PA:108-110` | Od etapu 14; budżet kontekstu RAG (11.12) dopiero w etapie 17. |
| C6 | Trwała wiedza w pamięci | PASS | `PA:72` (5.2: `save_user_preference`) | |
| R1 | Dozwolone „nie wiem” | PASS | `PA:72` (5.3: `needsHuman` w prompcie) | Wymuszenie kodem z 10.6 nie wchodzi, zostaje sama reguła promptu. |
| R2 | Ugruntowanie z cytowaniami | PARTIAL | `PA:67` „z cytowaniami (zadania 3.1 i 5.2)” | Walidacji cytowań (5.4) i unikalnych identyfikatorów źródeł (11.2) nie ma w planie. Dwa wyszukiwania w jednej turze dają dwa różne fragmenty pod `S1` (ustalenie 32). |
| R3 | Walidacja wyjścia | PASS | `PA:34`, `PA:73` (7.5) | `toolStrategy`, Zod, `INVALID_DECISION`. |
| R4 | Bramka człowieka | PARTIAL | `PA:72-74`, `PA:115-116`, `PA:143` | Bramka jest od etapu 8. W etapach 8–14 zwrot poniżej limitu wykonuje się bez zatwierdzenia i bez reguły „tylko na polecenie pracownika” (11.15 w etapie 15), a RAG działa od etapu 7: dokument może zlecić zwrot. Pakiet decyzji (11.26) w „Dalej”. |
| R5 | Niezależny weryfikator | FAIL | zadania 5.4 nie ma w planie; 11.26 w „Dalej” (`PA:143`) | Odpowiedź modelu trafia do pracownika bez sprawdzenia cytowań i bez sprawdzenia, czy zwrot naprawdę się wykonał. Sędzia ugruntowania działa tylko w evalach (etap 12). |
| R6 | Wyniki narzędzi jako niezaufane | PARTIAL | `PA:115`, `PA:123` | Owijanie dokumentów (11.8) w etapie 15, a RAG i zwrot od etapów 7–8. Do etapu 15 chroni tylko preambuła z 5.2. Temat ticketu bez oznaczenia jako dane, jak w planie głównym. |
| R7 | Najmniejsze uprawnienia | PARTIAL | `PA:123`; 10.3 nie ma w planie | MCP obok `request_refund` z regułą 11.15. Narzędzie zwrotu nie sprawdza roli `support:agent`, więc każda tożsamość może zlecić zwrot. |
| R8 | Idempotentne zapisy | FAIL | `PA:85` (7.3 w etapie 10); 4.3 i 10.2 nie ma w planie; 11.25 w „Dalej” | Zatwierdzenia od etapu 8, a `Idempotency-Key` od etapu 10. Lease wątku (4.3) nie ma w żadnym etapie, choć wymagają go 7.4 i 7.5. Bez 11.25 ponowienie po pełnym zwrocie daje fałszywe `EXCEEDS_REMAINING`, a dwie równoległe rozmowy mogą razem zwrócić więcej niż wartość zamówienia. Audyt zwrotów tylko w logu (bez 10.2). Testów nie ma (`PA:9`). |
| R9 | Informacja zwrotna po guardrailu | PARTIAL | `PA:86` (5.3); 11.24 w „Dalej” | Teksty guardraili są. Po odrzuceniu zwrotu i drugiej próbie pracownik dostaje `FALLBACK_ANSWER_TEXT` (ustalenia 49–50). |
| R10 | Granice zakresu | PARTIAL | brak w materiale; 10.8 nie ma w planie | Brak przykładów spoza zakresu w evalach. |
| R11 | Rozłączenie i wiadomości w trakcie tury (chat) | FAIL | `PA:55` | Zamknięcie karty przerywa bieg. Drugiej wiadomości w trakcie biegu plan nie opisuje; bez lease (4.3) dwa biegi mogą pisać do jednego checkpointu (Review Focus 1). |
| R12 | Dostęp tylko do własnych danych | PARTIAL | `PA:43`, `PA:54`, `PA:73`, `PA:85` | Stan końcowy jak w planie głównym. W etapach 3–9 endpointy rozmów działają bez tożsamości: `GET /v1/conversations/:id` (etap 8) pokazuje rozmowę każdemu, kto zna jej identyfikator. |
| E1 | Zbiór regresyjny | PARTIAL | `PA:97`; 8.3 i 10.8 nie ma w planie; 11.18 i 11.19 w „Dalej” | Dataset jest od etapu 12, ale nikt go nie uruchamia przed zmianą promptu: brak bramki w CI. Brak przypadków złośliwych i spoza bazy. Przy „bez testów” to jedyna automatyczna ochrona przed regresją. |
| E2 | Automatyczna ocena | PASS | `PA:97` (8.1: ugruntowanie) | Uzasadnienie przed werdyktem (11.27) w „Dalej”. |
| E3 | Tracing | PARTIAL | `PA:84`; 10.7 nie ma w planie | LangSmith od etapu 10, a zwroty od etapu 8. Biegi bez `requestId`, więc trace nie łączy się z logiem żądania. |
| E4 | Błędy z produkcji zasilają evale | PARTIAL | `PA:130` (11.16) | Feedback od etapu 17. Brak próbkowania i procedury „zła ocena → przykład”. |
| E5 | Długa praca asynchronicznie | PASS | `PA:73` | Zatwierdzenie czeka w checkpoincie. |
| E6 | Wersje promptów i wycofanie | PASS | `PA:102` (11.5), `PA:131` (11.20) | Od etapu 13; wcześniej wersja promptu = commit. |

### Podsumowanie obszarów

| Obszar | PASS | PARTIAL | FAIL | UNKNOWN | N/A |
| --- | --- | --- | --- | --- | --- |
| S Wybór | 2 | 1 | 0 | 1 | 0 |
| A Architektura | 4 | 4 | 0 | 0 | 0 |
| C Kontekst i koszt | 4 | 2 | 0 | 0 | 0 |
| R Niezawodność | 2 | 7 | 3 | 0 | 0 |
| E Evale i observability | 3 | 3 | 0 | 0 | 0 |

### Antywzorce

- Live execution without gate (w oknie etapów 8–14): zwrot poniżej limitu wykonuje się od razu, a polecenie może przyjść z dokumentu w bazie wiedzy (`PA:67`, `PA:72`, `PA:115-116`).
- Retry loop (częściowo): jak w planie głównym, a do etapu 10 nawet bez `toolRetryMiddleware` i limitów wywołań.
- Pozostałych antywzorców nie wykryto.

## Poprawki (ranking)

| # | Check | Co zmienić | Gdzie | Wysiłek | Dlaczego teraz |
| --- | --- | --- | --- | --- | --- |
| 1 | R4, R7 | Od etapu 8 do etapu 15 każdy zwrot przez HITL: `REFUND_AUTO_APPROVE_LIMIT_MINOR=0` w `.env.example` (schemat dopuszcza 0). W etapie 15 przywrócić limit razem z 11.15. Sprawdzenie roli w narzędziu zwrotu (10.3) dopisać do etapu 8. | `PLAN-ALTERNATYWNY.md` etapy 8 i 15, config | S | Przez 7 etapów dokument z bazy wiedzy może zlecić zwrot bez człowieka. Zbieżne z propozycją 3 we wcześniejszej ocenie. |
| 2 | R8 | Zadanie 4.3 (lease i magazyn idempotencji) do etapu 5, bo wymaga go 7.4. Do etapu 8 dopisać 7.3, 10.2 i 11.25. | etapy 5 i 8 | M | Podwójne kliknięcie, ponowienie albo dwie rozmowy dają podwójny albo zbyt duży zwrot. Zbieżne z propozycjami 2 i 4 wcześniejszej oceny. |
| 3 | R12 | Uwierzytelnianie i tożsamość (7.2) przenieść do etapu 5, przed pierwszy endpoint rozmowy. | etapy 5 i 10 | S | Bez tożsamości `thread_id` nie zawiera użytkownika, a `GET` rozmowy pokazuje ją każdemu. Zbieżne z propozycją 1 wcześniejszej oceny. |
| 4 | A4 | Do etapu 10 dopisać 11.1 (zerowanie liczników w `beforeAgent`, `exitBehavior: "error"`). Od etapu 4 jawny `recursionLimit: env.RECURSION_LIMIT` (`zasady.md`). Licznik kolejnych błędów narzędzia jak w poprawce 4 oceny planu głównego. Jednostki bez zmian: kroki grafu, wywołania modelu, wywołania narzędzi. | etapy 4 i 10 | S | Bez 11.1 pierwsze przekroczenie limitu blokuje rozmowę na stałe i pokazuje pracownikowi angielski komunikat błędu. |
| 5 | R5, R2 | Do etapu 7 dopisać 5.4 (`validateCitations`, `finalizeSupportAnswer`), 10.6 i 11.2. Do etapu 8 sprawdzenie w biegu, czy odpowiedź o wykonanym zwrocie ma wynik `REFUND_EXECUTED` (wyrażenie z 11.26). | etapy 7 i 8 | M | Bez tego odpowiedź może cytować nieistniejące źródło albo mówić o zwrocie, który się nie wykonał. |
| 6 | E1 | Do etapu 12 dopisać bramkę CI (8.3) i przypadki złośliwe oraz spoza bazy (10.8). 11.18 i 11.19 przenieść z „Dalej” do etapu 12. | etap 12 | M | Przy decyzji „bez testów” evale są jedyną automatyczną kontrolą zmian promptu. Zbieżne z propozycją 10 wcześniejszej oceny. |
| 7 | E3 | LangSmith z anonimizacją (1.2) i `requestId` w biegach (10.7) przenieść do etapu 3. | etapy 3 i 10 | S | Zwroty działają od etapu 8, a ślad biegów dopiero od etapu 10. Zbieżne z propozycją 8 wcześniejszej oceny. |

Odłożone:
- `R6` — poprawka 1 wyłącza do etapu 15 skutek wstrzyknięcia (zwrot bez zatwierdzenia). Owijanie tematu ticketu: poprawka 2 w ocenie planu głównego.
- `R7` (MCP w osobnym subagencie) — poprawka 1 w ocenie planu głównego; dotyczy etapu 16 tak samo.
- `R9` (11.24), `A1`, `E4` — limit 7 poprawek; szczegóły w ocenie planu głównego (poprawki 6 i 7).
- `R11` — check czatowy, nieobowiązkowy.

## Nowe feature'y

Ten sam agent co w planie głównym, więc feature'y z tamtej oceny (F-14.6, F-6.11, F-8.3, F-3.9, F-14.4, F-1.10) pasują i tu. Poniżej tylko te, które plan alternatywny potrzebuje bardziej albo wcześniej.

| # | F-ID | Feature | Co daje użytkownikowi | Wysiłek | Guardrail w parze |
| --- | --- | --- | --- | --- | --- |
| 1 | F-3.10 | Raport z listą „Not created” | Bez 11.24 pracownik po odrzuconym albo zablokowanym zwrocie dostaje ogólny tekst awaryjny. Lista niewykonanych operacji z powodem (`REFUND_REJECTED reason=…`, limit) mówi, co się nie stało. | S | G-5 |
| 2 | F-8.3 | Najwyżej 3 pytania doprecyzowujące | Agent z etapu 4 pyta o numer ticketu i kwotę zamiast zgadywać. | S | G-15 |
| 3 | F-14.6 | Kontekst bieżącej strony | Numer ticketu z UI w kontekście biegu; nie liczy się jako polecenie zwrotu. | S | n/d (odczyt) |

### Poza katalogiem

- [pomysł modelu] Lista kontrolna „zadania pominięte” na końcu planu alternatywnego: każde zadanie planu głównego, którego nie ma w etapach ani w „Dalej”, z jednym zdaniem, dlaczego. Dziś 4.3 i 5.4 wypadły bez śladu, choć zależą od nich etapy 5 i 7.

## Do weryfikacji z właścicielem

- Czy pominięcie zadań 4.3, 5.4, 10.2, 10.3, 10.6, 10.7, 10.8, 11.1 i 11.2 było celowe (poprawki 2–5).
- Czy decyzja M-1 obejmuje evale (`E1`), skoro plan alternatywny zostawia etap 12.
- `S4`: miejsce przetwarzania danych (punkt T5).
