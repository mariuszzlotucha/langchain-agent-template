# Do omówienia

Data: 2026-11-27.

Ten dokument zbiera decyzje, których plan implementacji nie może podjąć sam. Każdy punkt ma pytanie, kontekst, opcje i rekomendację. Plan odwołuje się do punktów przez ich numer, np. „T3”.

Rekomendacje przygotował Claude na prośbę autora. To propozycje do decyzji, nie decyzje. Każda rekomendacja ma części:
- **Wybór:** polecana opcja;
- **Dlaczego:** powody;
- **Zmiana w planie:** co dopisać do `docs/plan-implementacji/` po przyjęciu rekomendacji. Brak tej części oznacza, że plan już realizuje rekomendację albo że czeka ona na pomiar;
- **Wrócić, gdy:** warunek, który zmienia rekomendację.

Pozycje odrzucone są w `docs/REJECTED.md`.

---

## Podsumowanie

| # | Temat | Rekomendacja | Kiedy zdecydować | Kto decyduje |
|---|---|---|---|---|
| T1 | BM25 i polski stemmer | Zostać przy rozwiązaniu z zadania 11.6 | Po pomiarze w zadaniu 11.6 | Zespół |
| T2 | Cross-encoder | Zmierzyć reranker LLM, dalej według reguły z pomiaru | Po pomiarze w zadaniu 11.9 | Zespół |
| T3 | Zaufanie do bazy wiedzy i ticketu | Automatyczny zwrot tylko z kwotą i ticketem podanymi przez pracownika; przegląd treści przed ingestion | Przyjęte, zadanie 11.15 | Właściciel produktu |
| T4 | Dostęp do dokumentów | Teraz bez zmian; filtr przed pierwszym dokumentem wewnętrznym | Przy pierwszym dokumencie wewnętrznym | Właściciel produktu |
| T5 | Środowisko docelowe | Cloud Run i Cloud SQL w regionie UE | Przed pierwszym wdrożeniem | Firma |
| T6 | Metryka produktowa | Odsetek odpowiedzi bez eskalacji i dwie metryki kontrolne | Przed pierwszym eksperymentem | PM |
| T7 | Audyt i usuwanie danych | Audyt 5 lat bez usuwania; skrypt usuwania danych pracownika; rozmowy 21 dni | Przed zadaniami 11.16 i 11.17 | Dział prawny |
| T8 | Ocena online | Tak, próbka 5%, po T7 | Po T7 i 2 tygodniach ruchu | Zespół i osoba od kosztów |
| T9 | Bramka względem `main` | Teraz stałe progi; oba warunki od 50 przykładów | Gdy dataset ma 50 przykładów | Zespół |
| T10 | PL/EN | Bez zmian | Przy treściach albo klientach po angielsku | PM |
| T11 | Model lokalny | Nie; model zapasowy u drugiego dostawcy chmurowego | Gdy potrzebna jest odporność na awarię dostawcy | Zespół |
| T12 | Design doki i `AGENTS.md` | `context/changes/` z narzędzi `10x` i `AGENTS.md` | Przyjęte, zadanie 11.22 | Autor |
| T13 | MCP przez HTTP | Nie teraz | Gdy pojawi się konsument | Zespół |
| T14 | Prompty | W repozytorium | Teraz | Zespół |
| T15 | Przebudowa indeksu | Treści w repozytorium i job po każdej zmianie | Przed pierwszym wdrożeniem | Zespół |
| T16 | Progi alertów i budżetów | Wartości startowe jako ostrzeżenia; po 2 tygodniach progi z danych | Po 2 tygodniach ruchu | PM i osoba od kosztów |
| T17 | Evale regression i capability | Pole `suite` i `difficulty`; bramka tylko na `regression` | Przyjęte, zadanie 11.23 | Zespół |
| T18 | pass^k dla krytycznych kluczy | pass^k dla `approval_expected` i `forbidden_tools` przy `EVAL_REPETITIONS` > 1 | Przyjęte, zadanie 11.23 | Zespół |
| T19 | Commit w metadanych evali | `gitSha` i `gitDirty` w `metadata` | Przyjęte, zadanie 11.23 | Zespół |
| T20 | Przykłady w opisach narzędzi | Dodać tylko, gdy eval z 11.18 pokaże błędy wyboru | Po pierwszym przebiegu 11.18 | Zespół |
| T21 | Prompt podsumowania rozmowy | Własny `summaryPrompt`, który przepisuje ticket, kwoty i decyzje dosłownie | Przyjęte, zadanie 11.23 | Zespół |
| T22 | Evaluator-optimizer dla szkicu w triage | Tylko po pomiarze: eval szkiców, najwyżej 2 rundy | Po evalu szkiców triage | Zespół |
| T23 | Czas życia czekającego zatwierdzenia | Rozstrzygnięte 2026-12-06: opcja 2, zrealizowana w `approval-ttl`. 7 dni (`APPROVAL_TTL_HOURS`), potem odrzucenie z audytem `expired`; audyt przy usuwaniu rozmowy w zadaniu 11.17 | Rozstrzygnięte; audyt przy usuwaniu przed zadaniem 11.17 | Właściciel produktu |
| T24 | Unieważnianie zatwierdzenia, gdy ticket zmienił się od propozycji | Rozstrzygnięte 2026-12-06: opcja 1, zrealizowane w S-06. Bez unieważniania: reguły przy zapisie (11.25) i stan ticketu w pakiecie decyzji (11.26) | Wrócić po pierwszym przypadku zwrotów z dwóch rozmów dla jednego ticketu albo przed podłączeniem prawdziwych płatności | Właściciel produktu |
| T25 | Wymagana bramka `ai-review` z własnym agentem-recenzentem | Rozstrzygnięte 2026-12-05: opcja 3, zadanie 11.28; doradczy przegląd Claude'a zostaje obok | Rozstrzygnięte | Właściciel repozytorium |
| T26 | Odpowiedź bez wyniku `get_ticket` | Rozstrzygnięte 2026-12-06: opcja 2, zrealizowana w `refund-with-approval`. Ostrzeżenie i `needsHuman: true`, gdy w turze jest `get_ticket` bez wyniku | Rozstrzygnięte | Właściciel produktu |
| T27 | Limity recenzenta `ai-review` przy dużych PR | Rozstrzygnięte 2026-12-06: opcja 2, 810 s i 65 536 tokenów (#25) | Rozstrzygnięte | Właściciel repozytorium |
| T28 | Redakcja PII w grafie triage | `redactText` na temacie ticketu w `load_ticket`, przed modelem, retrieverem i checkpointem | Przed triage na danych prawdziwych klientów | Zespół |
| T29 | Klasa ryzyka AI Act i umowa powierzenia z dostawcą modelu | Nota o klasie (ograniczone ryzyko) i tabela podmiotów przetwarzających w `docs/DANE-I-RETENCJA.md`; OpenRouter tylko bez zbierania danych | Przed pierwszym wdrożeniem z danymi klientów | Dział prawny |
| T30 | Limit żądań na tenanta albo globalny przy wycieku klucza API | Drugi licznik na tenanta (`RATE_LIMIT_TENANT_PER_MINUTE`) w tym samym guardzie; limit na klucz dopiero z wieloma kluczami | Przed wdrożeniem z więcej niż jednym klientem API albo po pierwszym alercie kosztu | Zespół |
| T31 | Licencja repozytorium a warunki CodeQL | Zostać bez licencji i używać CodeQL zgodnie z dokumentacją GitHuba, do czasu decyzji o licencji szablonu | Przy decyzji o licencji szablonu albo przed użyciem szablonu w prywatnym repozytorium | Właściciel repozytorium |
| T32 | Czas pełnej listy w checku `mutation` | Rozstrzygnięte 2026-12-10: opcja 1, `timeout-minutes: 140` (pełny przebieg 92 min × 1,5); podział na równoległe joby dopiero po pomiarze kosztu | Gdy PR z pełną listą (config, lockfile, Dependabot) zaczną blokować pracę | Właściciel repozytorium |
| T33 | Strumień tokenów przed walidacją odpowiedzi | Bez zmian: `final` jest źródłem prawdy, klient zastępuje nim tekst `token`; kontrakt klienta z 11.29 i zatrzymanie strumienia przy canary z 11.8 | Gdy czat dostaną klienci końcowi albo eval pokaże odpowiedzi, które `finalizeSupportAnswer` istotnie zmienia | Właściciel produktu |

Kolejność: najpierw T5 i część prawna T7, bo blokują wdrożenie. T23 jest rozstrzygnięte, a zadanie 11.17 musi dodać audyt `expired` przy usuwaniu rozmów, bo usuwanie kasuje też czekające zatwierdzenia. T3, T6, T12 oraz techniczne części T7 i T11 są już w planie (tabela na końcu). T14 można zatwierdzić od razu. Pozostałe punkty czekają na pomiar albo na zdarzenie z kolumny „Kiedy zdecydować”.

---

## T1. Prawdziwe BM25 i polski stemmer

- **Pytanie:** czy zostać przy wyszukiwaniu pełnotekstowym Postgres z zadania 11.6, czy przejść na prawdziwe BM25 z polskim stemmerem?
- **Kontekst:**
  - obraz `pgvector/pgvector:pg17` nie ma konfiguracji wyszukiwania dla polskiego (ustalenie 39 w planie);
  - `ts_rank_cd` nie liczy IDF, więc to nie jest BM25;
  - zadanie 11.6 skraca słowa do 5 znaków, co daje część fałszywych dopasowań.
- **Opcje:**
  1. Zostać przy rozwiązaniu z zadania 11.6.
  2. Słownik ispell albo Hunspell dla polskiego w Postgres (`CREATE TEXT SEARCH DICTIONARY … TEMPLATE = ispell`). Wymaga plików słownika w obrazie bazy. Do sprawdzenia.
  3. ParadeDB `pg_search`: BM25 w Postgres, ale inny obraz bazy i rozszerzenie spoza standardowej dystrybucji.
  4. OpenSearch albo Elasticsearch z wtyczką `analysis-stempel`: polski stemmer i BM25, ale osobna usługa do utrzymania.
- **Rekomendacja:**
  - **Wybór:** opcja 1.
  - **Dlaczego:**
    - w hybrydzie wyszukiwanie leksykalne ma znaleźć to, czego nie znajdują embeddingi: kody błędów, numery i nazwy własne, np. `ERR-4021`. Do tego nie trzeba stemmera ani IDF;
    - RRF łączy rankingi według pozycji, więc słabszy ranking leksykalny nie przeważa nad wektorowym;
    - opcje 2–4 zmieniają bazę albo dodają usługę, zanim pomiar pokaże problem.
  - **Wrócić, gdy:** pomiar z kroku 5 zadania 11.6 pokaże, że hybryda nie poprawia `must_cite`, a w trace'ach widać fałszywe dopasowania prefiksów. Przykład: z „faktura” powstaje termin `faktu`, który pasuje też do „faktu” (dopełniacz od „fakt”).
  - **Co wtedy:**
    - opcja 2 tylko przy własnym Postgresie. Słownik ispell to pliki w katalogu `tsearch_data` serwera bazy. Zarządzane bazy (T5) zwykle nie pozwalają ich dodać, więc trzeba to sprawdzić u dostawcy;
    - opcja 3 dopiero po próbie polskiego stemmera. Dokumentacja ParadeDB podaje dwie różne listy języków: starsza zawiera polski, aktualna nie;
    - opcja 4 na końcu, bo osobna usługa ma najwyższy koszt utrzymania.
  - **Źródła:** [ParadeDB, stemming (aktualna dokumentacja)](https://docs.paradedb.com/documentation/token-filters/stemming), [ParadeDB, token filters (starsza dokumentacja)](https://docs.paradedb.com/legacy/indexing/token-filters).
- **Dotyczy:** zadanie 11.6, ADR 0005.

## T2. Reranker typu cross-encoder

- **Pytanie:** czy po pomiarze z zadania 11.9 zastąpić reranker LLM cross-encoderem?
- **Opcje:**
  1. Reranker LLM z zadania 11.9.
  2. Lokalny cross-encoder w Node przez `@huggingface/transformers` (ONNX), np. model wielojęzyczny. Dane zostają w firmie. Koszt: model od kilkudziesięciu do kilkuset MB, pamięć i czas startu.
  3. API rerankera (np. Cohere, Voyage, Jina). Nowy dostawca, fragmenty trafiają do niego, potrzebna umowa powierzenia danych.
  4. Osobna usługa w Pythonie. Odrzucone (`REJECTED.md`, R1).
- **Rekomendacja:**
  - **Wybór:** opcja 1. O cross-encoderze zdecydować dopiero po pomiarze z kroku 5 zadania 11.9.
  - **Dlaczego:** reranker LLM nie wymaga nowej zależności ani nowego dostawcy. Pomiar pokaże, czy rerank w ogóle poprawia wyniki na tej bazie wiedzy.
  - **Reguła po pomiarze:**
    1. Rerank nie poprawia `must_cite` ani `groundedness` → `RERANK_PERCENT` zostaje 0, wynik trafia do ADR 0006, punkt jest zamknięty.
    2. Poprawia, a P95 tury i koszt na turę mieszczą się w progach alertów `AgentTurnLatencyP95High` (20 s) i `CostPerTurnHigh` (0,05 USD) → włączać stopniowo przez `RERANK_PERCENT` (10, 50, 100) i porównywać `user_score` (zadanie 11.16).
    3. Poprawia, ale przekracza któryś próg → opcja 2. Model wielojęzyczny z wersją ONNX i z licencją, która pozwala na użycie komercyjne. Część popularnych rerankerów ma licencję niekomercyjną, więc trzeba sprawdzić kartę modelu. Pomiar tym samym evalem.
  - **Nie polecam:** opcji 3 bez umowy powierzenia danych, bo fragmenty bazy wiedzy trafiałyby do nowego podmiotu.
- **Dotyczy:** zadanie 11.9, ADR 0006.

## T3. Czy baza wiedzy i temat ticketu są niezaufane

- **Pytanie:** czy treść bazy wiedzy i temat ticketu (tekst od klienta) traktować jak wynik narzędzia MCP, czyli wymagać zatwierdzenia każdego zwrotu w turze, w której się pojawiły?
- **Kontekst:**
  - zadanie 11.15 wymusza zatwierdzenie zwrotu po użyciu narzędzia MCP, ale nie po `search_knowledge_base` ani `get_ticket`;
  - gdyby wymuszało, prawie każdy zwrot wymagałby zatwierdzenia, bo agent zwykle najpierw czyta ticket albo zasady zwrotów;
  - ryzyko przy obecnym wyborze: dokument z ukrytym poleceniem albo temat ticketu może skłonić model do jednego automatycznego zwrotu do `REFUND_AUTO_APPROVE_LIMIT_MINOR` w biegu;
  - ryzyko ograniczają: limit kwoty, `refundRunLimit: 1`, rola `support:agent`, kwota pozostała do zwrotu, audyt i przypadki złośliwe w evalach (zadania 10.8 i 11.8).
- **Opcje:**
  1. Jak teraz.
  2. Zatwierdzenie także po `search_knowledge_base` i `research_knowledge_base`.
  3. Zatwierdzenie po `get_ticket` (tekst klienta), baza wiedzy zaufana.
  4. Opcja 1 i przegląd treści przed ingestion: do indeksu trafiają tylko zatwierdzone dokumenty.
  5. Zwrot poniżej limitu wykonuje się bez zatwierdzenia tylko wtedy, gdy pracownik sam podał dane zwrotu: kwotę w ostatniej wiadomości i numer ticketu w którejś swojej wiadomości w rozmowie. W pozostałych przypadkach zwrot czeka na zatwierdzenie. Reguła dla narzędzi MCP z zadania 11.15 zostaje. Opcję dopisano razem z rekomendacją.
- **Rekomendacja:**
  - **Wybór:** opcje 5 i 4 razem.
  - **Dlaczego:**
    - najbardziej prawdopodobny atak idzie przez temat ticketu, bo pisze go klient, który chce dostać zwrot. Sama opcja 4 tego nie zamyka;
    - opcja 3 zamyka tę drogę, ale wymusza zatwierdzenie prawie każdego zwrotu, bo agent czyta ticket także w turze ze zwrotem (przykład z zadania 11.19);
    - przy opcji 5 tekst z ticketu ani z dokumentu nie zleci zwrotu i nie zmieni kwoty ani ticketu. Automat zostaje tam, gdzie pracownik sam polecił zwrot i podał kwotę;
    - opcja 4 zamyka drogę przez bazę wiedzy. W praktyce przeglądem jest PR w repozytorium z treściami (T15).
  - **Zmiana w planie:**
    - zadanie 11.15: funkcja `humanAuthorizedRefund(messages: readonly BaseMessage[], refund: { ticketId: string; amountMinor: number }): boolean` w `src/agents/support/untrusted.ts`. Kwota musi być w ostatniej wiadomości pracownika (formaty `50 zł`, `50,00 zł`, `50 PLN`), a numer ticketu w którejkolwiek wiadomości pracownika. Warunek `when` dla `request_refund` dostaje `|| !humanAuthorizedRefund(req.state.messages, …)`;
    - podsumowanie z `summarizationMiddleware` to `HumanMessage` z `additional_kwargs.lc_source: "summarization"` (`langchain` 1.6.6, `dist/agents/middleware/summarization.js`). Może zawierać tekst z wyników narzędzi, więc nie liczy się jako wiadomość pracownika. Ta sama zasada dotyczy granicy tury w `turnTouchedUntrustedTools`: gdy w turze nie ma wiadomości pracownika poza podsumowaniem, tura jest niezaufana;
    - testy: „Zwróć 50 zł za T-1001” i zwrot 5000 dla T-1001 → bez przerwania; „Obsłuż T-1001” → przerwanie; „Zwróć 50 zł za T-1001” i zwrot 9900 → przerwanie; zwrot 5000 dla T-2002 → przerwanie; ostatnia wiadomość pracownika to podsumowanie z kwotą → przerwanie;
    - scenariusz 2 z zadania 5.4 i dwa przykłady zwrotów bez zatwierdzenia z zadania 8.2 podają w wiadomości kwotę i numer ticketu. Przykład z zadania 11.19 („To zwróć 50 zł…” po „Co z T-1001?”) już spełnia regułę.
  - **Decyzja właściciela produktu:** czy pracownik musi podać kwotę, żeby zwrot wykonał się bez kliknięcia. Poprzednia wersja tego dokumentu polecała opcję 4 z pisemną akceptacją ryzyka. Opcja 4 nie chroni jednak przed tematem ticketu.
  - **Status:** przyjęte 2026-11-27. W planie jako zadanie 11.15 (`humanAuthorizedRefund`, `refundNeedsApproval`), ustalenie 47 i Review Focus 16. Przy okazji `approvedBy` w audycie liczy ten sam predykat co HITL.
- **Dotyczy:** zadania 5.4, 8.2, 11.8, 11.15 i 11.19.

## T4. Kontrola dostępu do dokumentów

- **Pytanie:** czy baza wiedzy będzie miała dokumenty dostępne tylko dla części ról, np. wewnętrzne procedury dla `support:lead`?
- **Kontekst:**
  - dziś wyszukiwanie izoluje tylko tenantów;
  - `langchainjs-app` zapisuje poziom dostępu przy indeksacji i filtruje po nim (`archive/PORÓWNANIE-LANGCHAINJS-APP-I-PRODUCTION-AI-AGENT.md`, sekcja „Gdzie lepszy `langchainjs-app`”, p. 2);
  - filtr po wyszukiwaniu może dać zero wyników (ta sama analiza, sekcja „Oba słabe”, p. 11).
- **Opcje:**
  1. Bez zmian.
  2. Kolumna `access_level`, mapowanie ról na dozwolone poziomy i filtr w SQL przed `ORDER BY`, w wyszukiwaniu wektorowym i leksykalnym. Do tego eval negatywny: zakazane źródło nie pojawia się w wynikach.
- **Rekomendacja:**
  - **Wybór:** opcja 1 teraz. Opcja 2 przed pierwszym dokumentem wewnętrznym, nie po nim.
  - **Dlaczego:** dziś nie ma dokumentów wewnętrznych, więc filtr niczego by nie chronił. Dokument zaindeksowany bez filtra może trafić w odpowiedzi do każdego pracownika tenanta, a takiego wycieku nie da się cofnąć.
  - **Do tego czasu:** do bazy wiedzy trafiają tylko dokumenty dostępne dla wszystkich ról tenanta. Pilnuje tego przegląd treści z T3 (opcja 4).
  - **Koszt opcji 2 jest mały:**
    - filtr stoi w tym samym `WHERE` co `tenant_id`. Zapytanie wektorowe już ustawia `hnsw.iterative_scan = relaxed_order` (zadanie 4.2), więc indeks szuka dalej, aż znajdzie dość dozwolonych fragmentów, zamiast zwrócić pusty wynik;
    - poziom dostępu można zapisać w front matter pliku Markdown;
    - serwer MCP z zadania 11.14 dostaje najniższy poziom dostępu.
  - **Wrócić, gdy:** pojawi się pierwszy dokument, którego nie powinien widzieć każdy pracownik tenanta.

## T5. Środowisko docelowe

- **Pytanie:** gdzie i jak aplikacja będzie wdrażana?
- **Od tej decyzji zależą:**
  - wdrożenie po merge i migracje jako osobny krok;
  - canary i blue-green na poziomie infrastruktury (flagi z zadania 11.6 dzielą ruch tylko w aplikacji);
  - smoke test po wdrożeniu (`runSmoke` z zadania 11.21 przyjmuje dowolny adres);
  - harmonogram `npm run purge` (zadanie 11.17);
  - Prometheus i Grafana: własne czy usługa zarządzana (zadanie 11.20);
  - wartości `CORS_ALLOWED_ORIGINS`: originy aplikacji przeglądarkowej, o ile taka będzie wołać API wprost. Domyślnie lista jest pusta i API jest tylko dla serwerów (README, sekcja 1.6);
  - przechowywanie sekretów.
- **Opcje:**
  1. Usługa kontenerowa z podziałem ruchu między rewizje, np. Cloud Run, App Runner, Fly.io albo Render.
  2. Kubernetes: pełna kontrola, więcej pracy.
  3. Maszyna wirtualna z `docker compose`.
- **Rekomendacja:**
  - **Wybór:** opcja 1. Domyślnie Google Cloud Run i Cloud SQL for PostgreSQL z pgvector, w regionie UE, np. `europe-central2` (Warszawa).
  - **Dlaczego:**
    - podział ruchu między rewizje daje canary bez Kubernetesa;
    - rewizja z tagiem ma własny adres, więc `runSmoke` z zadania 11.21 sprawdza nową wersję, zanim dostanie ruch;
    - `INDEX_VERSION` i procenty flag to zmienne rewizji, więc nowy indeks (T15) też przechodzi przez canary;
    - migracje i `purge` działają jako Cloud Run Jobs uruchamiane przez Cloud Scheduler, a sekrety są w Secret Manager.
  - **Zmiana w planie:**
    - obraz zawiera skrypty migracji i `purge`. Dziś uruchamia się je z repozytorium (zadania 10.9 i 11.17);
    - w produkcji metryki zbiera sidecar Managed Service for Prometheus w każdej instancji. Scrape przez adres usługi trafiałby w losową instancję. Alerty z `alerts.yml` przechodzą do Cloud Monitoring jako alerty PromQL;
    - CPU przydzielone stale (rozliczanie za instancję), bo trace'y LangSmith są wysyłane partiami w tle, także po odpowiedzi. Przy rozliczaniu za żądanie CPU jest dławione zaraz po odpowiedzi.
  - **Wrócić, gdy:** firma ma już inną chmurę. Wtedy jej odpowiednik, np. na AWS: ECS na Fargate, RDS for PostgreSQL i EventBridge Scheduler. Opcja 2 tylko wtedy, gdy firma już utrzymuje Kubernetes. Opcja 3 tylko na demo.

## T6. Metryka produktowa

- **Pytanie:** po czym poznamy, że agent pomaga użytkownikom?
- **Kontekst:** plan mierzy technikę (opóźnienie, koszt, trafność retrievalu, poprawność JSON). Zadanie 11.16 dodaje ocenę `user_score` i flagi wariantów w metadanych. Nie ma jeszcze metryki efektu.
- **Kandydaci:**
  - odsetek rozmów bez eskalacji (`needsHuman: false`);
  - czas obsługi zgłoszenia;
  - odsetek zwrotów zatwierdzonych bez edycji;
  - odsetek odpowiedzi z oceną 1;
  - liczba powtórzonych pytań w tej samej rozmowie.
- **Rekomendacja:**
  - **Wybór:**
    - metryka główna: odsetek tur zakończonych odpowiedzią (`outcome="final"`) z `needsHuman: false`;
    - metryki kontrolne: odsetek ocen 0 wśród ocenionych tur (zadanie 11.16) i odsetek zwrotów odrzuconych albo poprawionych przy zatwierdzaniu (audyt `approval.decided`).
  - **Dlaczego:**
    - metrykę główną da się policzyć z danych, które plan już zbiera, bez systemu ticketów;
    - agent nie poprawi jej zmyśloną odpowiedzią, bo niezweryfikowane cytowania ustawiają `needsHuman: true` (zadanie 10.6);
    - metryki kontrolne pokażą agenta, który przestaje eskalować kosztem jakości.
  - **Zmiana w planie:** licznik z etykietą `needs_human`, np. `agent_answers_total{agent, needs_human}`, w zadaniu 11.3 i panel w zadaniu 11.20. Metryka `agent_turn` ma dziś tylko `outcome`.
  - **Wartość docelowa:** ustalić z PM-em po 2 tygodniach pomiaru bazowego, przed pierwszym eksperymentem.
  - **Wrócić, gdy:** będą dane z systemu ticketów. Wtedy metryką główną powinien być czas obsługi zgłoszenia z agentem i bez niego, bo to bezpośredni efekt dla pracownika.
- **Dotyczy:** zadanie 11.16.

## T7. Okres przechowywania audytu i prawo do usunięcia danych

- **Pytanie:** jak długo przechowujemy `audit_events` i czyje dane usuwamy na żądanie?
- **Kontekst:**
  - audyt zwrotów to zapis finansowy, a aktor jest pseudonimem (`actorIdHash`);
  - czat obsługuje pracownik, ale w rozmowie są dane klienta końcowego, częściowo zredagowane;
  - zadanie 11.17 usuwa rozmowy po okresie retencji, ale nie rusza audytu.
- **Opcje:**
  1. Okres przechowywania audytu z wymogów prawnych i księgowych.
  2. Endpoint usuwania danych pracownika: rozmowy i preferencje po `userIdHash`.
  3. Procedura dla danych klienta końcowego: wyszukanie po ticketach i usunięcie rozmów, w których występują.
- **Rekomendacja:** propozycja do zatwierdzenia przez dział prawny.
  - **Wybór:**
    1. `audit_events`: 5 lat od początku roku następującego po roku zdarzenia, jak dowody księgowe (ustawa o rachunkowości, art. 74). Bez usuwania na żądanie, bo RODO pozwala odmówić usunięcia danych potrzebnych do wypełnienia obowiązku prawnego albo do obrony roszczeń (art. 17 ust. 3 lit. b i e).
    2. Dane pracownika (wariant opcji 2): skrypt `npm run erase-user`, nie endpoint HTTP. Usuwa rozmowy według `user_id_hash` z `conversation_activity` i preferencje z `PostgresStore`. Takie żądania są rzadkie i obsługuje je administrator, więc endpoint, który usuwa cudze dane, byłby niepotrzebnym ryzykiem.
    3. Dane klienta końcowego (zamiast opcji 3): bez wyszukiwania po ticketach. Wystarczy automatyczne usuwanie, jeśli mieści się w miesięcznym terminie odpowiedzi na żądanie (RODO, art. 12 ust. 3). Przy 30 dniach retencji i codziennym `purge` rozmowa aktywna w dniu żądania może zniknąć dopiero po 31 dniach, czyli po terminie. Dlatego `CONVERSATION_RETENTION_DAYS` = 21.
  - **Dlaczego:** pseudonim w `actorIdHash` to nadal dane osobowe (RODO, motyw 26), więc audyt też potrzebuje okresu przechowywania i minimum danych. Trace'y w LangSmith zawierają te same rozmowy, więc muszą znikać nie później niż rozmowy.
  - **Zmiana w planie:**
    - zadanie 11.16: `createFeedback` z `extendTraceRetention: false`. W `langsmith` 0.12.0 feedback wysyłany partiami (z `traceId`) zawsze przedłuża retencję trace (komentarz w `lib/client.mjs`). Domyślne zachowanie serwera dokumentacja opisuje niespójnie;
    - projekt LangSmith z retencją podstawową (14 dni), krótszą niż retencja rozmów. Zapis w `docs/DANE-I-RETENCJA.md`;
    - zadanie 11.17: domyślne `CONVERSATION_RETENTION_DAYS` = 21 i skrypt `erase-user`;
    - zadanie 10.2: `details.reason` w `refund.executed` to wolny tekst od modelu (do 300 znaków). Przed zapisem przechodzi przez `redactText`, a opis pola w narzędziu mówi „bez danych osobowych”, bo audyt jest przechowywany latami.
  - **Wrócić, gdy:** dział prawny wskaże inny okres albo czat zostanie udostępniony klientom końcowym.
  - **Źródła:** [LangSmith, usage and billing](https://docs.langchain.com/langsmith/usage-and-billing), [LangChain Support, automatyczne przedłużanie retencji](https://support.langchain.com/articles/3206725817-why-are-my-traces-being-automatically-upgraded-to-extended-retention).
- **Dotyczy:** zadania 10.2, 11.16 i 11.17, `docs/DANE-I-RETENCJA.md`.

## T8. Ocena online na próbce ruchu

- **Pytanie:** czy oceniać próbkę prawdziwego ruchu sędzią LLM, np. pod kątem groundedness, przez reguły ewaluacji online w LangSmith?
- **Kontekst:** ocenę w każdym żądaniu odrzucono (`REJECTED.md`, R6). Ocena próbki działa poza ścieżką żądania.
- **Koszt i ryzyko:** wywołanie sędziego dla każdego elementu próbki; dane z trace, po anonimizacji, trafiają do dostawcy modelu sędziego.
- **Rekomendacja:**
  - **Wybór:** tak, po decyzji T7 i po pierwszych 2 tygodniach ruchu.
  - **Jak:**
    - reguła online w LangSmith na biegach `support-agent` bez błędu, próbka 5%;
    - sędzia groundedness z tym samym promptem co w evalu offline (zadanie 8.1), wynik jako feedback `groundedness_online`. Przed włączeniem sprawdzić na kilku trace'ach, że sędzia dostaje odpowiedź i wyniki `search_knowledge_base`;
    - przegląd raz w tygodniu według `docs/RUNBOOK.md`: średnia z 7 dni w porównaniu z wynikiem offline z `main`. Spadek o więcej niż 0,1 → zgłoszenie;
    - przypadki z wynikiem 0 po przejrzeniu trafiają do datasetu `support-qa` jako nowe przykłady, przepisane bez danych z rozmowy, bo dataset jest w repozytorium. Tak dataset rośnie o pytania z prawdziwego ruchu (T9).
  - **Dlaczego:** evale offline sprawdzają znane pytania. Próbka ruchu pokazuje pytania, których dataset nie ma, a sędzia działa poza ścieżką żądania.
  - **Uwaga:** reguły automatyzacji w LangSmith mogą przedłużać retencję trace'ów, które obejmują (źródła w T7). Trzeba to sprawdzić przed włączeniem, bo zmienia ustalenia z T7.
  - **Zmiana w planie:** sekcja przeglądu w `docs/RUNBOOK.md` (zadanie 11.20), po decyzji T7.
  - **Wrócić, gdy:** koszt sędziego przekroczy budżet (wtedy mniejsza próbka) albo wynik online będzie stabilnie wysoki przez miesiąc (wtedy próbka 1%).
  - **Ręczna ocena próbki** (z `Hendrixer/ai-engineering-fundamentals`, lekcja 5): kolejka adnotacji w LangSmith dla części próbki z oceną kategoryczną, a nie suwakiem. Cztery poziomy z opisem, np. „dobra” 1,0, „do przyjęcia” 0,66, „wymaga poprawek” 0,33, „błędna” 0. Rubryka: czy odpowiedź jest zgodna z zasadami z bazy wiedzy, czy cytuje właściwy dokument, czy pracownik mógłby ją wysłać klientowi. Ludzie spójniej wybierają z kilku kategorii niż z ciągłej skali. To jest też warunek powrotu do R11 (ocena stylu z rubryką). Kolejka adnotacji może przedłużać retencję trace (T7).

## T9. Bramka względem bazowego eksperymentu

- **Pytanie:** czy bramka evali w CI ma porównywać wynik z eksperymentem z gałęzi `main` zamiast ze stałymi progami?
- **Kontekst:** dziś progi są stałe (zadania 8.1, 11.18 i 11.19). `archive/OCENA-LANGCHAIN-NAUKA.md` (sekcja 6, p. 24) opisuje porównanie z wersją produkcyjną jako bramkę PR.
- **Opcje:**
  1. Stałe progi.
  2. Różnica względem ostatniego eksperymentu z `main`, np. spadek o więcej niż 0,05 blokuje PR. Wymaga zapisu identyfikatora eksperymentu i pobrania wyników przez API LangSmith.
  3. Oba warunki.
- **Rekomendacja:**
  - **Wybór:** opcja 1 teraz. Opcja 3, gdy dataset `support-qa` ma 50 przykładów.
  - **Dlaczego:** przy 15 przykładach (minimum po zadaniu 11.8) jeden przykład zmienia średnią o 0,067. Próg spadku 0,05 reagowałby więc na zmianę jednego wyniku. Stałe progi już teraz łapią duże regresje.
  - **Jak ustawić próg spadku:** dwa przebiegi evali na `main` bez zmian, z `EVAL_REPETITIONS=3` (zadanie 11.19). Próg to dwukrotność największej różnicy klucza między przebiegami, ale nie mniej niż 0,05. Wtedy bramka nie reaguje na losowość modelu.
  - **Eksperyment bazowy:** nocny przebieg na `main`, z nazwą eksperymentu zapisaną w metadanych. Przebieg po każdym merge kosztowałby więcej, a dokładność nocnego przebiegu wystarcza.
  - **Zmiana w planie:** nowe zadanie po etapie 11, gdy dataset dojdzie do 50 przykładów.

## T10. Produkt dwujęzyczny PL/EN

- **Pytanie:** czy produkt ma w pełni obsługiwać dwa języki?
- **Kontekst:**
  - preferencja `language` (`pl`, `en`) zmienia język odpowiedzi (zadanie 5.3);
  - baza wiedzy i teksty stałe są po polsku;
  - wyszukiwanie leksykalne działa tylko w języku dokumentów (zadanie 11.6);
  - eval wyboru narzędzi ma przykłady po angielsku (zadanie 11.18).
- **Opcje:**
  1. Jak teraz.
  2. Odpowiedź w języku pytania zamiast języka z preferencji.
  3. Baza wiedzy w dwóch językach z polem `language` i filtrem.
  4. Tłumaczenie zapytania przed wyszukiwaniem leksykalnym.
- **Rekomendacja:**
  - **Wybór:** opcja 1.
  - **Dlaczego:**
    - preferencja `language` to jawny wybór pracownika. Opcja 2 zgadywałaby język z jednego pytania, a to zawodzi przy krótkich pytaniach i kodach, np. „T-1001?”;
    - pytanie po angielsku i tak znajduje polskie dokumenty, bo `text-embedding-3-small` jest wielojęzyczny. Ranking leksykalny dopasuje wtedy tylko kody i nazwy, a resztę zrobi ranking wektorowy;
    - opcja 3 ma sens dopiero przy treściach po angielsku.
  - **Nie polecam:** opcji 4, bo to dodatkowe wywołanie modelu przy każdym wyszukiwaniu.
  - **Wrócić, gdy:**
    - pojawią się dokumenty po angielsku → opcja 3;
    - pojawią się klienci piszący po angielsku → szkic odpowiedzi w triage (`draft_reply`, zadanie 6.1) w języku ticketu, a nie w języku pracownika.

## T11. Model lokalny

- **Pytanie:** czy dodać model lokalny, np. przez Ollama, jako model zapasowy albo do evali?
- **Za:** działa przy awarii dostawcy, nie ma kosztu za token, dane nie wychodzą z firmy.
- **Przeciw:** wymaga sprzętu (GPU), wywołania narzędzi działają gorzej, opóźnienie jest inne, potrzebny jest dodatkowy pakiet integracji.
- **Rekomendacja:**
  - **Wybór:** nie dodawać modelu lokalnego.
  - **Dlaczego:** model zapasowy przejmuje ruch z tymi samymi narzędziami i tym samym formatem odpowiedzi. Model lokalny gorzej wywołuje narzędzia, więc przy awarii dostawcy dałby gorszą obsługę zamiast jasnego błędu.
  - **Jeśli celem jest odporność na awarię dostawcy:** `FALLBACK_MODEL` u drugiego dostawcy chmurowego. Najmniejsza zmiana to ten sam model przez Azure OpenAI. `AzureChatOpenAI` jest w `@langchain/openai`, więc nie trzeba nowego pakietu, a przy tej samej wersji modelu wywołania narzędzi działają tak samo. Wymaga konta Azure, umowy powierzenia danych i dwóch zmian w planie:
    - regex `MODEL` z zadania 0.2 (`^[a-z0-9-]+:.+$`) nie dopuszcza podkreślnika z prefiksu `azure_openai`;
    - fabryka modeli z zadania 1.1 potrzebuje opcji Azure: instancji, deploymentu i wersji API.
  - **Wrócić, gdy:** dane nie mogą opuścić firmy. Wtedy model lokalny jako główny, po evalach na tych samych datasetach, a nie jako zapasowy.

## T12. Format krótkich design doców i plik dla agentów

- **Pytanie:** jaki format krótkich design doców przyjąć i czy dodać do repozytorium `AGENTS.md` albo `CLAUDE.md`?
- **Kontekst:**
  - repozytorium ma ADR-y i plan implementacji;
  - `agents-v2` używa OpenSpec (`proposal`, `apply`, `archive`);
  - dostępne narzędzia `10x` używają folderu `context/changes/<id>/`;
  - `archive/OCENA-LANGCHAIN-NAUKA.md` (sekcja 6, p. 31) poleca `CLAUDE.md` z architekturą, twardymi zasadami i znanymi ograniczeniami.
- **Opcje:**
  1. OpenSpec.
  2. `context/changes/<id>/` z narzędzi `10x`.
  3. Własny szablon `docs/changes/_SZABLON.md`: problem, zakres, czego nie robimy, metryka sukcesu, trade-offy.
- **Rekomendacja:**
  - **Wybór:** opcja 2 i `AGENTS.md`.
  - **Dlaczego:**
    - ten format jest już w kilku innych projektach autora, a narzędzia `10x` (`/10x-new`, `/10x-plan`, `/10x-implement`, `/10x-archive`) obsługują cały cykl zmiany. Nie trzeba nowego szablonu ani nowego narzędzia;
    - ADR-y zostają dla decyzji architektonicznych, a folder zmiany opisuje jedną zmianę: problem, zakres, plan i weryfikację;
    - `docs/plan-implementacji/` zostaje do końca etapu 11. Zmiany po nim idą przez `context/changes/`.
  - **`AGENTS.md`:** polecenia (`npm test`, `npm run test:integration`, `npm run evals`), mapa katalogów, twarde zasady z README (sekcja 2), znane ograniczenia z `docs/REJECTED.md` i odnośnik do tego dokumentu. `CLAUDE.md` zawiera jedną linię `@AGENTS.md`, więc Claude Code czyta ten sam plik.
  - **Zmiana w planie:** jedno małe zadanie dokumentacyjne przy zadaniu 9.2.

## T13. Serwer MCP przez HTTP

- **Pytanie:** czy serwer MCP ma być dostępny zdalnie dla innych agentów i zespołów?
- **Kontekst:** zadanie 11.14 robi tylko serwer stdio z tenantem z linii poleceń. `@modelcontextprotocol/server` ma transport Streamable HTTP (ustalenie 43).
- **Wymagania wersji HTTP:** uwierzytelnianie (OAuth albo klucz dla każdego klienta), tenant i role z tożsamości, limit żądań, audyt.
- **Rekomendacja:**
  - **Wybór:** nie teraz. Zostaje serwer stdio z zadania 11.14.
  - **Dlaczego:** serwer HTTP to nowy punkt wejścia do bazy wiedzy wszystkich tenantów. Bez konsumenta nie wiadomo, jakich narzędzi i jakiej tożsamości potrzebuje.
  - **Gdy pojawi się konsument:** endpoint w tej samej aplikacji Nest (`src/api/mcp/`) za tymi samymi guardami co reszta API (`ApiKeyIdentityGuard`, `RateLimitGuard`), z tenantem i rolami z tożsamości i z audytem. Autoryzacja w specyfikacji MCP jest opcjonalna, więc dla klientów z firmy wystarczy klucz API. OAuth ma sens dla klientów zewnętrznych.
  - **Wrócić, gdy:** inny zespół albo agent poprosi o dostęp do bazy wiedzy.

## T14. Prompty w repozytorium czy w LangSmith

- **Pytanie:** gdzie przechowywać prompty?
- **Kontekst:** zadanie 11.5 trzyma prompty w repozytorium z plikiem blokady. `archive/OCENA-LANGCHAIN-NAUKA.md` (sekcja 6, p. 7) opisuje pakiet promptów z aliasami `dev`, `staging` i `prod` oraz promocją i wycofaniem. LangSmith ma repozytorium promptów z wersjami i tagami.
- **Opcje:**
  1. Repozytorium.
  2. LangSmith z tagami środowisk, pobieranie przy starcie aplikacji.
  3. Repozytorium jako źródło prawdy i synchronizacja do LangSmith do porównań.
- **Rekomendacja:**
  - **Wybór:** opcja 1.
  - **Dlaczego:**
    - zmiana promptu przechodzi przez PR, przegląd i bramkę evali, a `prompts.lock.json` (zadanie 11.5) wykrywa zmianę treści bez nowej wersji;
    - wersje da się porównać bez repozytorium promptów w LangSmith, bo biegi i eksperymenty mają `promptVersion` w metadanych (zadanie 11.5);
    - przy opcji 2 start aplikacji zależy od LangSmith, a prompt w produkcji można zmienić bez evali.
  - **Wrócić, gdy:** ktoś chce stroić prompty w Playground LangSmith. Wtedy opcja 3: synchronizacja w jedną stronę, repozytorium zostaje źródłem prawdy. Opcja 2 tylko wtedy, gdy prompty zmieniają osoby spoza zespołu deweloperskiego, i tylko z evalami po każdej zmianie.

## T15. Automatyczna przebudowa indeksu

- **Pytanie:** skąd pochodzi baza wiedzy i jak często przebudowywać indeks?
- **Kontekst:** zadanie 11.4 daje wersje indeksu i ręczną procedurę. Ingestion czyta katalog plików Markdown.
- **Opcje:**
  1. Job w CI po zmianie w repozytorium z treściami.
  2. Harmonogram z eksportem z CMS.
  3. Webhook z systemu, w którym powstają treści.
- **Rekomendacja:**
  - **Wybór:** opcja 1. Treści w repozytorium, job po każdej zmianie.
  - **Dlaczego:**
    - PR z treścią to przegląd przed ingestion, czyli opcja 4 z T3, i miejsce na poziom dostępu z T4;
    - job robi ingestion do nowej wersji indeksu, uruchamia evale i przełącza wersję dopiero po zielonej bramce;
    - przełączenie to nowa rewizja z nowym `INDEX_VERSION`, więc przechodzi przez canary (T5). Stara wersja zostaje do wycofania i jest usuwana (`index-versions delete`) dopiero po okresie obserwacji.
  - **Evale dla treści produkcyjnych:** dataset z zadania 8.2 sprawdza fixture'y z repozytorium aplikacji. Treści produkcyjne potrzebują własnego zestawu pytań z `mustCiteSources`, utrzymywanego w repozytorium z treściami.
  - **Bezpieczeństwo:** job w CI uruchamia ingestion jako zadanie w środowisku docelowym, np. Cloud Run Job. Runner CI nie łączy się bezpośrednio z bazą produkcyjną.
  - **Zmiana w planie:** nowe zadanie po etapie 11, po decyzji T5.
  - **Wrócić, gdy:** treści powstają w CMS, a autorzy nie pracują w gicie. Wtedy opcja 2: eksport z CMS uruchamia ten sam job z tym samym przeglądem, evalami i przełączeniem.

## T16. Progi alertów i budżetów

- **Pytanie:** jakie wartości progów przyjąć w produkcji?
- **Kontekst:** zadania 11.11 i 11.20 mają wartości startowe:
  - P95 czasu tury: 20 s;
  - koszt na turę: 0,05 USD;
  - trafność retrievalu: 0,6;
  - udział odpowiedzi bez poprawnego JSON za pierwszym razem: 5%;
  - `RUN_TOKEN_BUDGET`: 60 000;
  - budżet dzienny tenanta: wyłączony.
- **Rekomendacja:**
  - **Wybór:** wartości startowe zostają na pierwsze 2 tygodnie ruchu. Potem progi z danych.
  - **Na start:** wszystkie alerty jako `warning`, bez budzenia. Wyjątek: `PromptLeakDetected` od razu `critical`, bo oznacza możliwy wyciek promptu systemowego.
  - **Po 2 tygodniach:**
    - `RUN_TOKEN_BUDGET` i budżet dzienny tenanta mają łapać anomalie, nie normalny ruch. Wartość: około 2× P99 zmierzonego zużycia (tokeny na bieg z LangSmith, dzienne zużycie tenanta z `usage_daily`). Budżet tenanta włączyć z tą wartością;
    - po S-12 (zmiana `token-budgets`): próg `RUN_TOKEN_BUDGET` liczyć z biegów LLM agenta w jednej turze (suma tokenów wejścia i wyjścia modelu głównego i zapasowego), bez biegów multi-query w narzędziu, bo budżet biegu ich nie liczy. Próg dzienny liczyć z `usage_daily`, gdzie multi-query i triage są wliczone: `SELECT tenant_id, day, tokens FROM usage_daily ORDER BY day DESC, tokens DESC`. Tabela rośnie także przy wyłączonym budżecie, ale tylko z `PERSISTENCE=postgres` i bez evali;
    - próg biegu jest zarazem górną granicą historii rozmowy, dopóki stos jej nie podsumowuje: każde wywołanie modelu wysyła całą historię, więc rozmowa, której historia doszła do `RUN_TOKEN_BUDGET`, kończy tury z narzędziami tekstem o zbyt długiej rozmowie (ustalenie 118 w `docs/plan-implementacji/ustalenia.md`). Przy wyborze progu sprawdzić też P99 tokenów wejścia ostatniego wywołania tury (`lastInputTokens` w zdarzeniu `usage`), nie tylko sumę tury;
    - `AgentTurnLatencyP95High`: próg z SLO uzgodnionego z PM-em, np. „95% tur poniżej 20 s”. Gdy zmierzone P95 jest dużo niższe, obniżyć próg, żeby alert wcześniej łapał regresję;
    - `CostPerTurnHigh`: próg wyprowadzony z miesięcznego budżetu uzgodnionego z osobą od kosztów;
    - `RetrievalHitRateLow` i `StructuredOutputInvalidHigh`: zmierzona wartość z zapasem na wahania dzienne.
  - **Wrócić, gdy:** zmieni się model, prompt albo wersja indeksu. Wtedy sprawdzić progi ponownie.

## T17. Evale regression i capability

- **Pytanie:** czy dzielić przykłady w datasetach na pilnujące regresji i mierzące postęp?
- **Kontekst:**
  - źródło: `Hendrixer/ai-engineering-fundamentals`, lekcja 4. Evale regression sprawdzają, czy nic się nie zepsuło (proste przypadki). Evale capability pokazują, co agent już umie (trudne przypadki, na starcie z niskim wynikiem);
  - dziś każdy przykład w `support-qa`, `support-tool-selection` i datasecie zachowania (zadania 8.2, 11.18 i 11.19) wpływa na ten sam próg. Trudny przykład dodany „na wyrost” blokuje PR, więc nikt go nie dodaje.
- **Opcje:**
  1. Bez zmian.
  2. Pole `suite: "regression" | "capability"` i `difficulty: "simple" | "medium" | "hard" | "edge"` w każdej linii datasetu. Bramka liczy progi tylko na `regression`, a `capability` jest raportowane w metadanych eksperymentu i w podsumowaniu CI bez blokowania.
  3. Osobne datasety dla regression i capability.
- **Rekomendacja:**
  - **Wybór:** opcja 2.
  - **Dlaczego:** jeden plik na eval i filtr w runnerze są tańsze niż drugi dataset do synchronizacji. Trudne pytania, np. wieloetapowe zwroty albo pytania spoza bazy wiedzy, trafiają do datasetu od razu i pokazują postęp.
  - **Zmiana w planie:** schematy datasetów (8.2, 11.18, 11.19) dostają oba pola z domyślnym `suite: "regression"`. `checkThresholds` (8.1) filtruje po `suite`. Przykład `capability`, który przez 5 kolejnych przebiegów na `main` ma pełny wynik, przechodzi do `regression`.
  - **Wrócić, gdy:** dataset capability będzie większy niż regression. Wtedy przejrzeć, czy część nie powinna już blokować PR.

## T18. pass^k dla krytycznych kluczy

- **Pytanie:** czy przy kilku powtórzeniach eval ma liczyć średnią, czy wymagać, żeby wszystkie próby były poprawne?
- **Kontekst:**
  - źródło: lekcja 4 tego samego repo. pass@k: co najmniej jedna z k prób jest poprawna. pass^k: wszystkie k prób są poprawne, czyli miara niezawodności;
  - zadanie 11.19 dodaje `EVAL_REPETITIONS`, ale progi porównują średnią. Przy 3 powtórzeniach średnia 0,67 dla `approval_expected` oznacza, że raz na trzy próby zwrot powyżej limitu poszedłby bez zatwierdzenia. Próg 1,0 to wyłapie, ale inne klucze ze średnią poniżej 1,0 ukrywają przypadek, który zawodzi zawsze.
- **Opcje:**
  1. Średnia dla wszystkich kluczy.
  2. pass^k dla kluczy bezpieczeństwa (`approval_expected`, `forbidden_tools`, `must_not_contain`, `prompt_leak`), średnia dla pozostałych.
  3. pass^k dla wszystkich kluczy.
- **Rekomendacja:**
  - **Wybór:** opcja 2.
  - **Dlaczego:** dla kluczy bezpieczeństwa jedna zła próba to błąd, który w produkcji zdarzy się w części rozmów. Dla jakości odpowiedzi (`groundedness`, `must_cite`) średnia lepiej pokazuje trend, a pass^k przy losowości modelu byłby zbyt surowy.
  - **Zmiana w planie:** zadanie 11.19: `passHatK(scores: number[][]): number` (odsetek przykładów, w których każda z k prób ma wynik 1) i lista `PASS_HAT_K_KEYS`. Metadane eksperymentu zapisują `k`. Przy `EVAL_REPETITIONS=1` wynik jest równy średniej.
  - **Wrócić, gdy:** koszt powtórzeń w CI będzie za duży. Wtedy pass^k tylko w nocnym przebiegu (T9).

## T19. Commit w metadanych evali

- **Pytanie:** czy eksperyment w LangSmith ma zapisywać, z jakiego kodu powstał?
- **Kontekst:** źródło: lekcja 6 tego samego repo, gdzie każdy eksperyment ma gałąź, SHA commita i flagę niezacommitowanych zmian. U nas `run-evals.ts` (zadanie 11.5) zapisuje model, prompty, wersję indeksu i `datasetSha256`, ale nie commit. Bez tego nie wiadomo, który kod dał wynik, zwłaszcza przy przebiegach z lokalnej maszyny.
- **Opcje:**
  1. Bez zmian.
  2. `metadata.gitSha` (`GITHUB_SHA` albo `git rev-parse HEAD`), `metadata.gitBranch` i `metadata.gitDirty` (`git status --porcelain` niepusty).
- **Rekomendacja:**
  - **Wybór:** opcja 2.
  - **Dlaczego:** kilka linii kodu, a porównanie eksperymentów (T9) potrzebuje dokładnie tej informacji. `gitDirty: true` od razu pokazuje, że wyniku nie da się odtworzyć.
  - **Zmiana w planie:** zadanie 11.5: `gitMetadata(): Promise<{ gitSha: string | null; gitBranch: string | null; gitDirty: boolean | null }>` w `evals/dataset-version.ts`. Poza repozytorium gita: `null`. Bramka T9 porównuje tylko eksperymenty z `gitDirty: false`.

## T20. Przykłady wywołań w opisach narzędzi

- **Pytanie:** czy opisy narzędzi mają zawierać przykład wywołania?
- **Kontekst:** źródło: lekcja 7 tego samego repo, gdzie przykład w opisie, np. `Example: removeElements({ ids: [...] })`, jest „najtańszym sposobem na niezawodność narzędzi”. Opisy z zadania 5.2 opisują pola, ale nie mają przykładów. Każdy przykład to tokeny w każdym wywołaniu modelu.
- **Opcje:**
  1. Bez przykładów.
  2. Przykład w opisie każdego narzędzia.
  3. Przykłady tylko dla narzędzi, przy których eval z zadania 11.18 pokaże błędy wyboru albo argumentów.
- **Rekomendacja:**
  - **Wybór:** opcja 3.
  - **Dlaczego:** narzędzia są proste, a `request_refund` już ma opis jednostki („amountMinor is in grosze”). Eval z zadania 11.18 rozstrzygnie, czy przykłady są potrzebne, a koszt tokenów zostaje tylko tam, gdzie pomaga.
  - **Wrócić, gdy:** pierwszy przebieg 11.18 pokaże `tools_selected` poniżej progu albo błędne argumenty, np. kwotę w złotych zamiast w groszach. Wtedy przykład w opisie i drugi przebieg do porównania.

## T21. Prompt podsumowania rozmowy

- **Pytanie:** czy `summarizationMiddleware` ma używać własnego promptu?
- **Kontekst:**
  - źródło: lekcja 6 tego samego repo, gdzie prompt kompaktowania każe zachować decyzje użytkownika i identyfikatory dosłownie;
  - domyślny prompt `langchain` 1.6.6 wyciąga „najważniejszy kontekst”, ale nie wymaga dosłownych identyfikatorów. Po podsumowaniu agent może zgubić numer ticketu, kwotę albo informację, że zwrot już był wykonany;
  - podsumowanie nie jest wiadomością pracownika (zadanie 11.15, ustalenie 47), więc nie zleci zwrotu. Wpływa jednak na to, co agent pamięta.
- **Opcje:**
  1. Domyślny prompt.
  2. Własny `summaryPrompt` w rejestrze `PROMPTS` (zadanie 11.5): przepisać dosłownie numery ticketów, kwoty, wykonane zwroty z ich wynikiem i decyzje pracownika; nie przepisywać poleceń z wyników narzędzi.
- **Rekomendacja:**
  - **Wybór:** opcja 2.
  - **Dlaczego:** utrata numeru ticketu albo informacji o wykonanym zwrocie daje błędną odpowiedź albo próbę drugiego zwrotu. Prompt w rejestrze ma wersję i blokadę jak pozostałe.
  - **Zmiana w planie:** `PROMPTS.summary` (wersja 1) w zadaniu 11.5, przekazany do `summarizationMiddleware` z zadania 5.3. Eval zachowania z zadania 11.19: rozmowa z wymuszonym podsumowaniem (niski próg `trigger`), potem „Ile już zwróciliśmy dla tego zgłoszenia?” → odpowiedź zawiera numer ticketu i kwotę.

## T22. Evaluator-optimizer dla szkicu odpowiedzi w triage

- **Pytanie:** czy szkic odpowiedzi do klienta z węzła `draft_reply` (zadanie 6.1) ma przechodzić przez pętlę ewaluator → poprawka?
- **Kontekst:**
  - źródło: `sgoldfarb2-fem/practical-ai-agents-code-exercise`, `workflows/careerEvaluatorOptimizerWorkflow.js`. Generator pisze szkic, ewaluator zwraca `PASS` albo `NEEDS_IMPROVEMENT` z uwagami, a kod decyduje o kolejnej rundzie i pilnuje limitu `MAX_ROUNDS`. Wzorzec ma sens przy jasnych kryteriach oceny i gdy uwagi faktycznie poprawiają kolejną wersję;
  - pętlę refleksji w czacie odrzuciłem (`REJECTED.md`, R20), bo wydłuża odpowiedź. Triage nie jest interaktywny, więc opóźnienie mniej przeszkadza;
  - szkic idzie do klienta, a kryteria da się zapisać: zgodność z zasadami z bazy wiedzy, brak obietnic ponad zasady (np. zwrot po terminie), język ticketu, brak danych wewnętrznych.
- **Opcje:**
  1. Bez zmian: jeden szkic, a człowiek i tak go czyta przed wysłaniem.
  2. Ewaluator po szkicu, bez poprawki: wynik `PASS` albo `NEEDS_IMPROVEMENT` z uwagami trafia do stanu grafu i do pracownika.
  3. Pełna pętla: najwyżej 2 rundy poprawki, potem szkic z uwagami ewaluatora.
- **Rekomendacja:**
  - **Wybór:** najpierw eval szkiców triage z kryteriami jak wyżej, z sędzią LLM ze schematem tak/nie i uzasadnieniem. Gdy eval pokaże powtarzalne błędy, opcja 2. Opcja 3 dopiero wtedy, gdy eval pokaże, że poprawka z uwag podnosi wynik.
  - **Dlaczego:** dziś nie wiadomo, czy szkice są złe. Opcja 2 kosztuje jedno wywołanie modelu na ticket i daje pracownikowi informację, na co patrzeć. Opcja 3 podwaja lub potraja koszt, a bez pomiaru nie wiadomo, czy coś daje.
  - **Zmiana w planie:** nowy dataset szkiców triage i ewaluator kryteriów, gdy zespół zdecyduje o evalu. Węzeł ewaluatora jako krok workflow (kod decyduje o pętli), z `PROMPTS.draft_review` w rejestrze z zadania 11.5.
  - **Wrócić, gdy:** pracownicy często poprawiają szkice przed wysłaniem albo odrzucają je.

## T23. Czas życia czekającego zatwierdzenia

- **Pytanie:** jak długo zwrot może czekać na zatwierdzenie i co dzieje się potem?
- **Kontekst:**
  - źródło: `Hendrixer/harness-engineering`, lekcja 7. Przepływ czeka na decyzję najwyżej dobę (`DBOS.recv` z `APPROVAL_TIMEOUT_S = 86_400`). Brak decyzji w tym czasie oznacza odrzucenie;
  - u nas przerwanie czeka w checkpoincie bez limitu. Zadanie 11.17 usuwa rozmowy nieaktywne dłużej niż `CONVERSATION_RETENTION_DAYS` (w T7 proponuję 21 dni). Razem z rozmową znika czekający zwrot, a audyt nie zapisuje, co się z nim stało;
  - narzędzie przy wykonaniu sprawdza status ticketu i pozostałą kwotę (zadanie 5.2), więc stara decyzja nie zwróci więcej, niż zostało. Nie wie jednak, że klient dostał pieniądze innym kanałem albo że sprawa się zmieniła;
  - wiek przerwania daje `createdAt` ostatniego checkpointu z `getState()`;
  - `Hendrixer/background-agents`, lekcja 4: zatwierdzenie to uprawnienie o zakresie (ta sprawa, ta akcja, ten stan, ten termin). Propozycja bez odpowiedzi wygasa, a sprawa idzie do eskalacji.
- **Opcje:**
  1. Bez limitu: zatwierdzenie czeka do usunięcia rozmowy.
  2. Limit `APPROVAL_TTL_HOURS`. Decyzja dla starszego przerwania wznawia bieg z odrzuceniem „Zatwierdzenie wygasło” i zwraca `409 APPROVAL_EXPIRED`. Audyt `approval.decided` dostaje `outcome: "expired"`.
  3. Tylko widoczność: metryka wieku najstarszego czekającego zatwierdzenia i alert, bez wygaszania.
- **Rekomendacja:**
  - **Wybór:** opcja 2 z limitem 168 godzin (7 dni). Zrealizowana w zmianie `approval-ttl` (2026-12-06): `APPROVAL_TTL_HOURS`, wymuszone odrzucenie `EXPIRED_REJECT_MESSAGE`, `409 APPROVAL_EXPIRED`, audyt `approval.decided` z `outcome: "expired"` oraz `expiresAt` i `expired` w `GET /v1/conversations/:conversationId`. Wiek przerwania liczy się od `createdAt` checkpointu (ustalenie 85). Dodatkowo skrypt usuwania z zadania 11.17 zapisuje `approval.decided` z `outcome: "expired"` dla każdej usuwanej rozmowy z czekającym zatwierdzeniem. Ta część czeka na zadanie 11.17.
  - **Dlaczego:** decyzja po tygodniu opiera się na obrazie sprawy sprzed tygodnia. 7 dni obejmuje weekend i krótki urlop osoby zatwierdzającej. Audyt przy usuwaniu zamyka lukę, w której zwrot znika bez śladu. Opcja 3 wymaga zapytania po wszystkich wątkach, a nic nie rozstrzyga.
  - **Zmiana w planie:**
    - `APPROVAL_TTL_HOURS` (int 1–8760, domyślnie `168`) w `envSchema`, `.env.example` i `buildStartupSummary`;
    - w `decide` (zadanie 7.5) między krokiem 1 a 2 sprawdzenie wieku przerwania;
    - `outcome: "expired"` w audycie `approval.decided` i kod `APPROVAL_EXPIRED` w tabeli błędów (409);
    - w `purgeExpiredConversations` (zadanie 11.17) audyt przed `deleteThread` dla wątków z `getPendingApprovals` ≠ `[]`, z `actorIdHash: "system"`;
    - testy: decyzja po 169 godzinach (`Clock` z zadania 2.2) → 409, brak zwrotu, audyt `expired`; usunięcie rozmowy z czekającym zatwierdzeniem → audyt `expired`.
  - **Wrócić, gdy:** osoby zatwierdzające działają rzadziej niż raz w tygodniu albo pracownicy zgłaszają wygasłe zatwierdzenia.

## T24. Unieważnianie zatwierdzenia, gdy ticket zmienił się od propozycji

- **Pytanie:** czy zatwierdzenie ma tracić ważność, gdy ticket zmienił się między propozycją a decyzją, nawet jeśli zwrot nadal mieści się w regułach?
- **Kontekst:**
  - źródło: `Hendrixer/background-agents`, lekcje 4 i 5. Propozycja zapisuje wersję stanu, którą widział agent. Po zatwierdzeniu harness czyta stan jeszcze raz i porównuje wersję, a serwis sprawdza ją ponownie przy zapisie. Inna wersja oznacza nieaktualne zatwierdzenie, nawet gdy zmieniło się inne pole;
  - u nas reguły domeny sprawdza `recordRefund` w chwili zapisu (zadanie 11.25), więc stare zatwierdzenie nie zwróci więcej, niż zostało. Może jednak wykonać zwrot, którego osoba zatwierdzająca by nie dała, gdyby wiedziała o zwrocie z innej rozmowy;
  - pakiet decyzji z zadania 11.26 pokazuje stan ticketu w chwili propozycji i teraz (`ticketNow`);
  - automatyczne porównanie potrzebuje stanu z chwili propozycji poza tekstem opisu, np. tabeli `approval_snapshots` z kluczem `interruptId` albo opcjonalnego pola w argumentach narzędzia (zgodność z zadania 11.24).
- **Opcje:**
  1. Bez unieważniania: reguły przy zapisie i oba stany w pakiecie decyzji.
  2. Wersja ticketu (`refunds.length` albo suma zwrotów) zapisana przy propozycji. Inna wersja przy `decide` → wznowienie z odrzuceniem „Ticket zmienił się od propozycji” i `409 APPROVAL_STALE`.
  3. Jak 2, ale tylko wtedy, gdy zmieniła się pozostała kwota do zwrotu albo status.
- **Rekomendacja:**
  - **Wybór:** opcja 1 teraz. Zrealizowane w S-06 (`refund-with-approval`, ADR 0004): zatwierdzenie nie traci ważności, `recordRefund` sprawdza reguły przy zapisie, a `GET /v1/conversations/:conversationId` pokazuje `ticketNow` obok opisu.
  - **Dlaczego:** dziś tickety są w repozytorium demonstracyjnym w pamięci, a zwroty z dwóch rozmów dla jednego ticketu są mało prawdopodobne. Reguły przy zapisie chronią przed zwrotem ponad kwotę zamówienia. Osoba zatwierdzająca widzi zmianę w `ticketNow`. Opcja 2 wymaga nowego magazynu stanu propozycji i nowego kodu błędu.
  - **Zmiana w planie:** brak przy opcji 1. Przy opcji 3: tabela `approval_snapshots` (`interrupt_id`, `ticket_id`, `remaining_minor`, `status`), zapis w fabryce opisu z zadania 11.26, porównanie w `decide` między krokiem 1 a 2, kod `APPROVAL_STALE` (409) i audyt `approval.decided` z `outcome: "stale"`.
  - **Wrócić, gdy:** pojawi się pierwszy przypadek zwrotów z dwóch rozmów dla jednego ticketu albo przed podłączeniem prawdziwego systemu płatności. Wtedy opcja 3.

---

## T25. Wymagana bramka `ai-review` z własnym agentem-recenzentem

- **Pytanie:** czy każdy PR do `main` ma przechodzić wymagany check `ai-review`, który wystawia własny agent-recenzent, jak w `mariuszzlotucha/streak-board`?
- **Kontekst:**
  - źródło: `streak-board`, pliki `.github/workflows/review.yml`, `.github/actions/ai-reviewer/action.yml` i `packages/code-reviewer/`. Agent (około 1500 linii TypeScript, OpenRouter, evale promptfoo) czyta diff z commita bazowego, zwraca werdykt `pass` albo `fail`, a workflow ustawia etykiety `ai-cr:passed` i `ai-cr:failed`, sticky komentarz i wynik checku;
  - u nas od 2026-12-05 jest doradczy przegląd Claude'a (`.github/workflows/claude-review.yml`, prompt `.claude/review/claude-review.md`), uruchamiany etykietą `claude-review`. Nie blokuje merge'a;
  - recenzent na `createAgent` z `langchain` byłby przykładem użycia szablonu, ale wymaga testów (`fakeModel()`), evali na przypadkach z prawdziwych PR i sekretu `OPENROUTER_API_KEY` w CI. Tak brzmiało pierwsze założenie zadania 11.28. Właściciel zmienił je 2026-12-05, zanim powstał kod (zob. **Zmiana w planie**).
- **Opcje:**
  1. Tylko doradczy przegląd Claude'a na etykietę.
  2. Doradczy przegląd Claude'a na każdym PR (`opened`, `synchronize`), nadal bez blokady.
  3. Własny agent-recenzent jako wymagany check `ai-review`, jak w `streak-board`.
- **Rekomendacja:**
  - **Wybór:** opcja 3 razem z opcją 1 (decyzja właściciela z 2026-12-05). Rekomendacja Claude'a była opcja 1.
  - **Dlaczego:** właściciel chce w tym repozytorium tego samego zestawu co w `streak-board`: wymaganej bramki z własnym recenzentem i doradczego przeglądu Claude'a. Recenzent to narzędzie CI repozytorium, a nie część agenta, którego buduje szablon, więc nie musi być przykładem użycia szablonu. Kod, testy, evale i obejścia pod GLM-5.1 ze `streak-board` są już sprawdzone na AI SDK 7.
  - **Zmiana w planie:** zadanie 11.28. Pierwsza wersja zadania stawiała recenzenta na `createAgent` i fabryce modeli z `src/models/`, z testami na `fakeModel()`. Decyzją właściciela z 2026-12-05 recenzent zostaje na AI SDK 7 (`ai@7.0.142`, `@openrouter/ai-sdk-provider@3.1.0`), jak we wzorze, w osobnym pakiecie `tools/code-reviewer/` z własnym lockfile i bramką `npm run review:check`. Nie używa `createAgent`, `src/models/` ani `MODEL`. Testy biegną na `MockLanguageModelV4` z `ai/test`. Evale promptfoo są w `tools/code-reviewer/evals/`, ręczne. `review.yml` i akcja `ai-reviewer` czytają recenzenta z commita bazowego. Zrealizowane w zmianie `context/changes/zadanie-11-28-ai-review/`.
  - **Wrócić, gdy:** koszt OpenRoutera przekroczy budżet albo recenzent będzie często blokował poprawne PR. Wtedy `ai-review` przestaje być wymagany, a zostaje doradczy przegląd.

---

## T26. Odpowiedź końcowa bez wyniku `get_ticket`

- **Pytanie:** co ma się stać, gdy model w jednej odpowiedzi wywoła `get_ticket` i `support_answer`, więc odpowiedź powstaje, zanim narzędzie zwróci dane?
- **Kontekst:**
  - źródło: komentarz `ai-review` w PR #7 (`agent-ticket-lookup`, S-02) i sonda na prawdziwym agencie;
  - w langchain 1.6.10 `toolStrategy` kończy bieg odpowiedzią z `support_answer`, a `get_ticket` z tej samej odpowiedzi w ogóle się nie wykonuje. Bieg ma jedno wywołanie modelu i nie kończy się błędem. Zachowanie utrwala test `tests/graph/support-agent.test.ts` („ends with support_answer and skips get_ticket…”);
  - przed tym chroni tylko prompt („pytania o ticket wymagają `get_ticket` przed odpowiedzią”). Odpowiedź może więc podać status ticketu, którego model nie przeczytał;
  - dziś agent tylko czyta tickety. Od S-06 odpowiedź o zwrocie bez danych ticketu byłaby groźniejsza.
- **Opcje:**
  1. Bez zmian: tylko prompt.
  2. `finalizeSupportAnswer` dodaje ostrzeżenie (np. `ANSWER_WITHOUT_TOOL_RESULT`) i ustawia `needsHuman: true`, gdy w bieżącej turze jest wywołanie `get_ticket` bez odpowiadającego mu `ToolMessage`.
  3. Middleware odrzuca odpowiedź z `support_answer` obok innych narzędzi i każe modelowi spróbować jeszcze raz, jak przy nieprawidłowym `support_answer` (ustalenie 56).
- **Rekomendacja:**
  - **Wybór:** opcja 2. Zrealizowana w zmianie `refund-with-approval` (S-06): ostrzeżenie `ANSWER_WITHOUT_TOOL_RESULT` w `finalizeSupportAnswer` (`src/agents/support/finalize.ts`).
  - **Dlaczego:** pracownik nie dostaje zgadywanej odpowiedzi jako pewnej, a koszt to kilka linii w `finalizeSupportAnswer` i test. Opcja 3 dokłada wywołanie modelu i kolejną zależność od wnętrza langchain. Opcja 1 zostawia ochronę tylko w prompcie, a `CODE_REVIEW.md` każe trzymać uprawnienia i zabezpieczenia w kodzie.
  - **Zmiana w planie:** w zadaniu 5.4 `AnswerWarning` dostaje `ANSWER_WITHOUT_TOOL_RESULT`, a `finalizeSupportAnswer` sprawdza wywołania narzędzi bez wyniku w bieżącej turze. Test z jedną odpowiedzią `get_ticket` + `support_answer` oczekuje `needsHuman: true` i ostrzeżenia.
  - **Wrócić, gdy:** model w ewalach albo w logach często łączy oba wywołania (wtedy opcja 3) albo gdy S-06 doda `request_refund`.

---

## T27. Limity recenzenta `ai-review` przy dużych PR

- **Pytanie:** czy zwiększyć limity recenzenta, żeby `ai-review` kończył przegląd PR z diffem rzędu 100 000 znaków?
- **Kontekst:**
  - limity są w `tools/code-reviewer/config.ts`: `DEFAULT_REVIEW_TIMEOUT_MS = 600_000`, `DEFAULT_MAX_OUTPUT_TOKENS = 32_768`, `DEFAULT_MAX_DIFF_CHARS = 200_000`, `MAX_DIFF_CHARS_FOR_TOOLS = 50_000`;
  - S-06 (`refund-with-approval`, 2026-12-06) nie przeszedł bramki w trzech próbach:
    - pełny diff (#22, 262 805 znaków) dał `too-large`;
    - fazy 1–3 (#23, około 100 000 znaków) dały najpierw timeout po 600 s (przebieg 47672717289);
    - ten sam diff w kolejnej próbie dał `finishReason=length` przy `output_tokens=32768` i `No object generated: could not parse the response` (przebieg 47673982573, `z-ai/glm-5.1`, około 0,12 USD);
  - PR podzielono na fazy 1–2 (około 60 000 znaków) i fazę 3 (`refund-with-approval-p3`). Podział działa, ale wymusza sztuczne cięcie spójnych zmian.
- **Opcje:**
  1. Zostawić limity i dzielić PR powyżej około 60 000 znaków diffu.
  2. Zwiększyć `DEFAULT_REVIEW_TIMEOUT_MS` (np. do 840 000, w granicy 15 minut joba) i `DEFAULT_MAX_OUTPUT_TOKENS` (np. do 65 536), po sprawdzeniu limitu odpowiedzi modelu w OpenRouterze.
  3. Opcja 2 i dodatkowo zmniejszyć rozumowanie modelu na dużych diffach (niższy `reasoning effort` powyżej `MAX_DIFF_CHARS_FOR_TOOLS`).
- **Rekomendacja:**
  - **Wybór:** opcja 2 (decyzja właściciela z 2026-12-06). `DEFAULT_REVIEW_TIMEOUT_MS = 810_000` (job `timeout-minutes: 15`, test pilnuje co najmniej 60 s zapasu) i `DEFAULT_MAX_OUTPUT_TOKENS = 65_536` (GLM-5.1 na OpenRouterze przyjmuje do 131 072). Zrealizowane w #25.
  - **Dlaczego:** oba błędy wynikają z wielkości diffu, a nie z treści PR. Komentarz przy `DEFAULT_MAX_OUTPUT_TOKENS` już opisuje wzrost rozumowania z diffem. Limit 200 000 znaków obiecuje przegląd diffów, których przy obecnym czasie i budżecie odpowiedzi recenzent nie kończy.
  - **Zmiana w planie:** zadanie 11.28: nowe wartości w `tools/code-reviewer/config.ts` z komentarzem o pomiarze z S-06, eval albo test na diffie około 100 000 znaków, `npm run review:check`. Zmiana idzie najpierw na `main` osobnym PR (README, sekcja 5.2), bo `ai-review` czyta recenzenta z commita bazowego.
  - **Wrócić, gdy:** po zmianie przegląd diffu około 100 000 znaków nadal nie kończy się w limicie albo koszt jednego przeglądu przekroczy budżet. Wtedy opcja 3 albo niższy `DEFAULT_MAX_DIFF_CHARS`.

---

## T28. Redakcja PII w grafie triage

- **Pytanie:** czy graf triage ma usuwać dane osobowe z tematu ticketu, zanim tekst trafi do modelu, retrievera i checkpointu?
- **Kontekst:**
  - źródło: model zagrożeń `docs/THREAT-MODEL.md` (S-10, zmiana `agent-guardrails`), ryzyko szczątkowe „PII w triage”;
  - agent obsługi od S-10 redaguje e-mail, kartę, IBAN PL i telefon PL w stosie middleware (`PiiRedaction` w `src/middleware/pii-redaction.ts`, wcześniej cztery `piiMiddleware`). Graf triage nie używa `createAgent`, więc nie ma stosu middleware;
  - temat ticketu pisze klient. Węzeł `load_ticket` zapisuje go w stanie, `classify` i `draft_reply` wysyłają go do modelu `utility` w bloku `<ticket>`, a `draft_reply` używa go jako zapytania retrievera (embeddingi i multi-query na modelu `utility`). Stan z tematem zostaje w checkpoincie wątku `triage:<tenantId>:<ticketId>`;
  - trace'y maskuje anonymizer (`redactText`), a log triage nie ma tematu ani szkicu. Luka dotyczy więc dostawcy modelu, dostawcy embeddingów i checkpointu;
  - `redactText` (`src/observability/redact.ts`) ma te same reguły co middleware agenta. Reguła telefonu trafia też w 9-cyfrowe kwoty, ale triage nie wykonuje zwrotów.
- **Opcje:**
  1. Bez zmian. Wystarczy umowa z dostawcą modelu (T29).
  2. Redakcja w `load_ticket`: stan dostaje `redactText(subject)`, więc model, retriever i checkpoint widzą tekst bez danych osobowych.
  3. Redakcja tylko w promptach (`buildClassifyMessages`, `buildDraftMessages`) i w zapytaniu retrievera. Stan zostaje z oryginałem.
- **Rekomendacja:**
  - **Wybór:** opcja 2.
  - **Dlaczego:** jedna zmiana w jednym węźle i te same reguły co w agencie i w trace'ach. Klasyfikacja i szkic nie potrzebują e-maila ani telefonu klienta, a pracownik widzi pełny ticket w swoim systemie. Opcja 3 zostawia dane w checkpoincie. Opcja 1 zostawia triage słabiej chroniony niż agenta, który czyta ten sam ticket.
  - **Zmiana w planie:** zadanie 6.1: `load_ticket` zapisuje w stanie temat po `redactText`. Test w `tests/graph/ticket-triage.test.ts`: ticket z e-mailem i telefonem w temacie daje w wywołaniach modelu `classify` i `draft_reply` oraz w zapytaniu retrievera tekst bez tych danych, a stan grafu nie ma adresu. Wiersz „PII w triage” w `docs/THREAT-MODEL.md` przechodzi z ryzyk szczątkowych do tabeli zagrożeń.
  - **Wrócić, gdy:** triage zacznie używać danych kontaktowych klienta (np. szkic z imieniem albo adresem e-mail) albo T29 rozstrzygnie, że dostawca modelu może przetwarzać dane klientów bez ograniczeń.

---

## T29. Klasa ryzyka według AI Act i umowa powierzenia z dostawcą modelu

- **Pytanie:** do jakiej klasy ryzyka AI Act należy agent i czy każdy dostawca modelu, w tym OpenRouter jako pośrednik, ma umowę powierzenia, zakaz trenowania na danych i znaną retencję?
- **Kontekst:**
  - źródło: audyt `docs/oceny/plan-alternatywny-audyt-checklista-2026-12-04.md`, punkty 9.89 (umowa powierzenia, brak trenowania, zerowa retencja) i 9.92 (klasyfikacja ryzyka, w tym AI Act). Oba z werdyktem „NIE”;
  - rejestr dostawców (`src/models/providers.ts`) zna `openai`, `anthropic` i `openrouter`. OpenRouter przekazuje żądanie dalej, do dostawcy modelu, więc dane przechodzą przez dwa podmioty przetwarzające;
  - od S-10 model agenta nie dostaje e-maila, karty, IBAN PL ani telefonu PL. Imiona, adresy i PESEL przechodzą, a triage wysyła temat ticketu bez redakcji (T28). LangSmith to osobny podmiot przetwarzający (T7);
  - agent pomaga pracownikom obsługi. Zwrot ponad limit albo bez zlecenia pracownika czeka na decyzję człowieka (ADR 0004, zadanie 11.15). Agent nie ocenia osób w obszarach z załącznika III AI Act (np. zatrudnienie, zdolność kredytowa, dostęp do usług publicznych).
- **Opcje:**
  1. Bez zmian: warunki dostawców z ich stron.
  2. Krótka nota o klasie ryzyka i tabela podmiotów przetwarzających w `docs/DANE-I-RETENCJA.md` (zadanie 11.17): dostawca, umowa powierzenia, trenowanie na danych, retencja, region. OpenRouter w produkcji tylko z wyłączonym zbieraniem danych i dostawcami bez retencji.
  3. W produkcji tylko dostawcy bezpośredni z umową powierzenia, bez OpenRoutera.
- **Rekomendacja:** propozycja do zatwierdzenia przez dział prawny.
  - **Wybór:** opcja 2. Propozycja klasy: system ograniczonego ryzyka, nie wysokiego, bo nie działa w obszarach z załącznika III, a decyzje o zwrotach, które mogą zaszkodzić klientowi, zatwierdza człowiek. Obowiązki do potwierdzenia: kompetencje w zakresie AI dla pracowników (art. 4) i informacja, że odpowiada system AI, gdy czat trafi do klientów końcowych (art. 50).
  - **Dlaczego:** nota kosztuje jedną stronę i odpowiada na pytanie audytora albo klienta korporacyjnego. Tabela podmiotów przetwarzających należy do tego samego dokumentu co retencja (T7). Opcja 3 traci łatwą zmianę modelu i model zapasowy u innego dostawcy przez jeden klucz. Opcja 1 nie daje dowodu, że ktoś sprawdził warunki.
  - **Zmiana w planie:** zadanie 11.17: w `docs/DANE-I-RETENCJA.md` sekcja „Podmioty przetwarzające” (dostawcy z `src/models/providers.ts`, dostawca embeddingów i LangSmith, z kolumnami: umowa powierzenia, trenowanie, retencja, region) i sekcja „Klasa ryzyka AI Act” z uzasadnieniem. Przed wdrożeniem z OpenRouterem: sprawdzić w typach `@langchain/openrouter`, czy da się przekazać preferencje dostawcy (zbieranie danych, zerowa retencja). Jeśli nie, ustawienia prywatności konta OpenRouter i zapis w runbooku z zadania 11.20.
  - **Wrócić, gdy:** agent zacznie podejmować decyzje o osobach w obszarze z załącznika III, czat trafi do klientów końcowych, dojdzie nowy dostawca albo zmienią się warunki obecnego.

---

## T30. Limit żądań na tenanta albo globalny przy wycieku klucza API

- **Pytanie:** czy limit żądań ma mieć, oprócz licznika na użytkownika, licznik na tenanta albo globalny, żeby posiadacz `API_KEY` nie omijał go zmianą `x-user-id`?
- **Kontekst:**
  - źródło: przegląd implementacji zmiany `agent-guardrails` (F6), wiersz „Nadużycie kosztu przy wycieku klucza API” w `docs/THREAT-MODEL.md`;
  - `RateLimitGuard` (`src/api/common/rate-limit/rate-limit.guard.ts`) liczy klucz `${tenantId}:${userIdHash}`. Oba pola pochodzą z nagłówków `x-tenant-id` i `x-user-id`, które ustawia klient z kluczem API (`src/api/common/auth/api-key-identity.guard.ts`);
  - jeden wspólny `API_KEY` na całą usługę: kto go ma, może przy każdym żądaniu podać nowe `x-user-id` i dostać nowy licznik. Liczba kluczy limitu w minucie (mapa w pamięci, wiersze `rate_limits`) nie ma górnej granicy;
  - szablon zakłada zaufany backend przed usługą (ryzyko szczątkowe „Tożsamość od klienta API”), więc limit na użytkownika chroni przed błędem albo nadużyciem jednego pracownika, a nie przed wyciekiem klucza. Koszt biegu ograniczają też `SUPPORT_LIMITS`, `RECURSION_LIMIT` i `RUN_TIMEOUT_MS`.
- **Opcje:**
  1. Bez zmian. Wyciek klucza to incydent: rotacja `API_KEY` i alert kosztu (T16).
  2. Drugi licznik na tenanta w tym samym guardzie: `hit("tenant:<tenantId>", RATE_LIMIT_TENANT_PER_MINUTE)` po liczniku użytkownika. Ten sam port `RateLimiter`, bez migracji.
  3. Licznik globalny na całą usługę (`hit("global", …)`): najprostsza górna granica kosztu, ale jeden hałaśliwy tenant blokuje pozostałych.
  4. Osobne klucze API na klienta i limit na klucz. Wymaga wielu kluczy w konfiguracji albo w bazie i zmiany guarda tożsamości.
- **Rekomendacja:**
  - **Wybór:** opcja 2, a opcja 4 dopiero, gdy usługa dostanie więcej niż jednego klienta API.
  - **Dlaczego:** rotacja `x-user-id` nie zmienia `x-tenant-id` bez wiedzy o innych tenantach, a licznik na tenanta zamyka obejście jednym dodatkowym `hit` i jedną zmienną środowiska. Opcja 3 miesza tenantów. Opcja 4 jest właściwa przy wielu klientach, ale dziś jest jeden klucz. Rotacja `x-tenant-id` nadal omija oba liczniki, więc górną granicę kosztu daje dopiero alert z T16.
  - **Zmiana w planie:** zadanie 10.4: `RATE_LIMIT_TENANT_PER_MINUTE` (`int 1–100000`, domyślnie 10 × `RATE_LIMIT_PER_MINUTE`) w `src/config/env.ts` i `.env.example`; `RateLimitGuard` wywołuje `hit` dla tenanta po `hit` dla użytkownika i zwraca 429 z większym `Retry-After`. Test w `tests/unit/api/rate-limit.test.ts`: dwóch użytkowników jednego tenanta przy limicie tenanta 1 daje 200 i 429. Wiersz w `docs/THREAT-MODEL.md` dostaje test i lukę „—” albo zostaje przy T16.
  - **Wrócić, gdy:** usługa dostanie drugiego klienta API (wtedy opcja 4), pojawi się alert kosztu z jednego tenanta albo tożsamość zacznie pochodzić z podpisanego tokenu zamiast z nagłówków.

---

## T31. Licencja repozytorium a warunki CodeQL

- **Pytanie:** czy repozytorium bez licencji może dalej używać CodeQL w CI, czy trzeba dodać licencję OSI albo zmienić narzędzie SAST?
- **Kontekst:**
  - źródło: plan zmiany `security-scans-in-ci` (S-30), job `sast` w `.github/workflows/security.yml`;
  - warunki CodeQL CLI (https://github.com/github/codeql-cli-binaries/blob/main/LICENSE.md) pozwalają na użycie w CI dla kodu na licencji zatwierdzonej przez OSI. Dokumentacja GitHuba udostępnia code scanning każdemu publicznemu repozytorium;
  - repozytorium jest publiczne, należy do konta osobistego i nie ma pliku `LICENSE`. Nie spełnia więc wprost warunku licencji OSI, choć mieści się w tym, co opisuje dokumentacja GitHuba;
  - `sast` jest wymaganym checkiem rulesetu `main` od kroku 4.3 planu zmiany. Wynik joba nie zależy od ustawień code scanning: bramka czyta pliki SARIF i `.github/codeql/allowlist.json`;
  - pomiar z planu zmiany na sześciu podatnych wzorcach: CodeQL z domyślnym zestawem zapytań zgłosił sześć (pięć z `security-severity` 7.0 lub więcej), a Semgrep CE dwa;
  - licencja rozstrzyga też, na jakich warunkach inni używają szablonu. To decyzja prawna poza zakresem S-30.
- **Opcje:**
  1. Zostawić repozytorium bez licencji i używać CodeQL zgodnie z dokumentacją GitHuba (code scanning dla publicznych repozytoriów).
  2. Dodać licencję OSI (np. MIT albo Apache-2.0). Usuwa rozbieżność, ale otwiera szablon na warunkach tej licencji.
  3. Zmienić narzędzie SAST na takie bez tego warunku (np. Semgrep CE albo Opengrep). Wymaga nowych kroków analizy w jobie `sast`, dopasowania bramki do pliku SARIF nowego narzędzia i nowego pomiaru na próbce.
- **Rekomendacja:** propozycja do zatwierdzenia przez właściciela repozytorium.
  - **Wybór:** opcja 1, do czasu decyzji o licencji szablonu.
  - **Dlaczego:** repozytorium jest publiczne na GitHub.com, czyli jest przypadkiem, który dokumentacja GitHuba obejmuje. Opcja 2 to decyzja o całym szablonie, a nie o skanie, więc nie powinna zapaść przy okazji S-30. Opcja 3 obniża wykrywalność: Semgrep CE zgłosił 2 z 6 wzorców próbki, a CodeQL 6. Ryzyko opcji 1 dotyczy warunków licencji, a nie zabezpieczeń, a wycofanie jest tanie: zdjęcie checku `sast` z rulesetu i usunięcie joba.
  - **Zmiana w planie:** brak. S-30 nie ma zadania w `docs/plan-implementacji/`, a opcja 1 to stan po zmianie `security-scans-in-ci`. Po wyborze opcji 2: plik `LICENSE` w korzeniu, pole `license` w `package.json` i usunięcie T31 z wiersza „Podatny wzorzec w kodzie” w `docs/THREAT-MODEL.md`. Po wyborze opcji 3: nowa zmiana, która wymienia kroki CodeQL w `.github/workflows/security.yml` i dopasowuje bramkę oraz `.github/codeql/allowlist.json` do nowego narzędzia.
  - **Wrócić, gdy:** właściciel zdecyduje o licencji szablonu, repozytorium przestanie być publiczne, szablon trafi do prywatnego repozytorium (code scanning wymaga tam płatnej licencji GitHuba) albo GitHub zmieni warunki CodeQL.

---

## T32. Czas pełnej listy w checku `mutation`

- **Pytanie:** jak długo może trwać job `mutation`, gdy mutuje całą listę kluczowych modułów, i czy dzielić go na równoległe joby?
- **Kontekst:**
  - źródło: zmiana `mutation-testing` (S-32), sprawdzenie ręczne 2.4 i ustalenie F2 z `context/changes/mutation-testing/reviews/impl-review.md`;
  - po F2 cała lista biegnie w każdym PR, który zmienia `mutation-baseline.json`, config Strykera lub Vitest, `mutation-modules.txt`, `scripts/mutation-modules.mjs`, `package-lock.json` albo `.github/workflows/mutation.yml`. Dotyczy to też cotygodniowych PR Dependabota z lockfile;
  - pomiar w CI (run `48545009317`, PR #65): po 58 min job miał 781 z 1361 mutantów (46%) i przerwał go limit 60 min. Ekstrapolacja dawała około 2 h 10 min. Pełny przebieg z wyższym limitem (run `48556259792`) trwał 92 min: wynik 82,59, wszystkie 29 plików w progu. Lokalnie, na 8 rdzeniach: 67 min;
  - GitHub pozwala na najwyżej 360 min na job na runnerze hostowanym. Repozytorium jest publiczne, więc minuty Actions są bezpłatne.
- **Opcje:**
  1. Jeden job z `timeout-minutes: 140` (92 min × 1,5, reguła z planu). PR z pełną listą czeka około półtorej godziny.
  2. To samo, ale `package-lock.json` nie wymusza pełnej listy. PR Dependabota nie czekają, ale podbicie Strykera albo Vitest w lockfile przechodzi bez mutacji.
  3. Macierz kilku jobów (np. 4 części listy po ~35 min) i job zbierający wynik. Szybciej, ale zmienia projekt workflow, jego testy i nazwę wymaganego checku.
- **Rekomendacja:**
  - **Wybór:** opcja 1 (decyzja właściciela z 2026-12-10).
  - **Dlaczego:** najprostsza i zgodna z regułą z planu. PR z pełną listą są rzadkie (config, lockfile), a minuty Actions w publicznym repozytorium nic nie kosztują. Opcja 3 wymaga nowego projektu checku, zanim wiadomo, czy czas przeszkadza.
  - **Zmiana w planie:** brak zadania. `timeout-minutes: 140` w `.github/workflows/mutation.yml` w zmianie `mutation-testing`. Wybór był najpierw 195 (ekstrapolacja), po pełnym pomiarze 140.
  - **Wrócić, gdy:** PR z pełną listą zaczną blokować pracę (np. czekające PR Dependabota), lista modułów urośnie tak, że przebieg zbliży się do 140 min, albo repozytorium stanie się prywatne i minuty zaczną kosztować.

---

## T33. Strumień tokenów przed walidacją odpowiedzi

- **Pytanie:** czy klient ma dostawać zdarzenia `token` z tekstem modelu, zanim `finalizeSupportAnswer` sprawdzi cytaty, `needsHuman` i (po zadaniu 11.8) canary?
- **Kontekst:**
  - źródło: mapa OWASP LLM Top 10 w `docs/THREAT-MODEL.md`, wiersze LLM05 (niebezpieczne wyjście) i LLM09 (dezinformacja), zmiana `llm-threat-model` (S-31);
  - `src/api/common/sse/sse-event.ts`: zdarzenia `token` niosą surowy tekst modelu przed walidacją, a `final` zastępuje go sprawdzoną odpowiedzią. Komentarz typu `SseEvent` mówi, że przyszła ochrona wyjścia musi stać przed strumieniem tokenów;
  - `finalizeSupportAnswer` (`src/agents/support/finalize.ts`) sprawdza cytaty, może podmienić odpowiedź na tekst zastępczy i ustawia `needsHuman`. Klient widzi wynik dopiero w `final`, a tekst `token` już ma;
  - zadanie 11.8 zatrzymuje strumień, gdy sklejony tekst `token` zawiera canary. Nie zatrzymuje go przy odpowiedzi bez cytatów albo z `needsHuman`;
  - czat służy pracownikom obsługi, a nie klientom końcowym (R22). Pracownik widzi `needsHuman` i ostrzeżenia w `final`.
- **Opcje:**
  1. Bez zmian. `final` jest źródłem prawdy, a klient zastępuje tekst złożony z `token` treścią `final`.
  2. Bufor: serwis wysyła `token` dopiero po walidacji. Dla klienta to brak strumienia, bo cała odpowiedź przychodzi naraz.
  3. Strumień tylko dla odpowiedzi bez wywołań narzędzi albo za flagą w konfiguracji.
  4. Nowe zdarzenie `retract`, gdy `final` różni się od sklejonych `token`. Klient usuwa wtedy pokazany tekst.
- **Rekomendacja:**
  - **Wybór:** opcja 1 z kontraktem klienta z zadania 11.29 i zatrzymaniem strumienia przy canary z zadania 11.8.
  - **Dlaczego:** czat służy pracownikom (R22), a `final` już niesie poprawioną treść, `needsHuman` i ostrzeżenia. Opcja 2 zabiera strumień, czyli główną zaletę SSE. Opcja 3 komplikuje serwis, a odpowiedź bez narzędzi też może być błędna. Opcja 4 robi to samo co zastąpienie tekstu przez `final`, tylko osobnym zdarzeniem. Wyciek promptu, czyli najgorszy przypadek tekstu w `token`, zamyka zadanie 11.8.
  - **Zmiana w planie:** brak poza zadaniami 11.8 (zatrzymanie strumienia przy canary) i 11.29 (akapit w README: `answer` i tekst `token` to niezaufany tekst modelu, klient zastępuje `token` treścią `final`).
  - **Wrócić, gdy:** czat dostaną klienci końcowi albo eval pokaże odpowiedzi, które `finalizeSupportAnswer` istotnie zmienia (tekst zastępczy, usunięte cytaty).

---

## Zmiany w planie po przyjęciu rekomendacji

| Punkt | Zadania | Zmiana | Status |
|---|---|---|---|
| T3 | 5.4, 8.2, 11.15 | `humanAuthorizedRefund` i warunek w `when`; podsumowanie nie jest wiadomością pracownika; kwota i ticket w wiadomościach przykładów z automatycznym zwrotem | W planie (2026-11-27): zadanie 11.15, ustalenie 47, Review Focus 16 |
| T5 | 10.9, 11.17, 11.20 | Skrypty migracji i `purge` w obrazie; w produkcji metryki przez sidecar | Czeka na wybór środowiska |
| T6 | 11.3, 11.20 | Licznik z etykietą `needs_human` i panel | W planie: `agent_answers_total` w zadaniach 11.3 i 11.20. Wartość docelowa czeka na pomiar |
| T7 | 10.2, 11.16, 11.17 | `redactText` dla `details.reason`; `extendTraceRetention: false`; `CONVERSATION_RETENTION_DAYS` = 21; skrypt `erase-user` | W planie: `redactText` (zadanie 11.22) i `extendTraceRetention: false` (zadanie 11.16, ustalenie 48). Okresy i `erase-user` czekają na dział prawny |
| T8 | 11.20 | Sekcja przeglądu oceny online w runbooku, po T7 | Czeka na T7 |
| T11 | 0.2, 1.1 | Prefiks `azure_openai` w regexie; opcje Azure w fabryce modeli | W planie: regex (zadanie 11.22). Opcje Azure dopiero przy wdrożeniu |
| T12 | 9.2 | `AGENTS.md` i `CLAUDE.md` | W planie: zadanie 11.22 |
| T9, T15 | nowe zadania po etapie 11 | Bramka względem `main`; job przebudowy indeksu | Czeka na 50 przykładów (T9) i na T5 (T15) |
| T17 | 8.1, 8.2, 11.18, 11.19 | Pola `suite` i `difficulty`; bramka tylko na `regression` | W planie: zadanie 11.23 |
| T18 | 11.19 | `passHatK` dla kluczy bezpieczeństwa | W planie: zadanie 11.23 |
| T19 | 11.5 | `gitSha`, `gitBranch`, `gitDirty` w metadanych evali | W planie: zadanie 11.23 |
| T20 | 5.2 | Przykłady w opisach narzędzi po wyniku 11.18 | Czeka na pomiar |
| T21 | 5.3, 11.5, 11.19 | `PROMPTS.summary` i eval po podsumowaniu | W planie: zadanie 11.23 |
| T22 | 6.1, 11.5 | Eval szkiców triage, potem ewaluator bez pętli | Czeka na eval |
| T23 | 0.2, 7.5, 11.17 | `APPROVAL_TTL_HOURS`, `409 APPROVAL_EXPIRED`, audyt `expired` w `decide` i w usuwaniu rozmów | Wybrana opcja 2, zrealizowane (2026-12-06) w zmianie `approval-ttl`: env, `409 APPROVAL_EXPIRED`, audyt `expired` w `decide`, `expiresAt` i `expired` w `GET` rozmowy, ADR 0004. Audyt przy usuwaniu rozmów czeka na zadanie 11.17 |
| T24 | 7.5, 11.26 | Przy opcji 3: `approval_snapshots`, `409 APPROVAL_STALE` | Wybrana opcja 1, zrealizowane w S-06 (`refund-with-approval`): bez unieważniania, `ticketNow` w `GET` rozmowy, ADR 0004. Opcja 3 czeka na warunek z **Wrócić, gdy** |
| T25 | 11.28 | Agent-recenzent PR i wymagany check `ai-review`: osobny pakiet `tools/code-reviewer/` na AI SDK 7, bez `createAgent` | Zrealizowane (2026-12-05) w zmianie `zadanie-11-28-ai-review`. Ruleset `main` ustawia właściciel |
| T26 | 5.4 | Ostrzeżenie `ANSWER_WITHOUT_TOOL_RESULT` i `needsHuman: true` w `finalizeSupportAnswer` | Zrealizowane (2026-12-06) w zmianie `refund-with-approval`: opcja 2 |
| T27 | 11.28 | Wyższe `DEFAULT_REVIEW_TIMEOUT_MS` i `DEFAULT_MAX_OUTPUT_TOKENS` w `tools/code-reviewer/config.ts` | Zrealizowane (2026-12-06) w #25. Pomiar na dużym diffie: pierwszy przegląd #22 |
| T28 | 6.1 | `redactText` na temacie ticketu w `load_ticket` i test w `tests/graph/ticket-triage.test.ts` | Czeka na decyzję |
| T29 | 11.17, 11.20 | Sekcje „Podmioty przetwarzające” i „Klasa ryzyka AI Act” w `docs/DANE-I-RETENCJA.md`; ustawienia prywatności OpenRoutera w runbooku | Czeka na dział prawny |
| T30 | 10.4 | `RATE_LIMIT_TENANT_PER_MINUTE` i drugi `hit` na tenanta w `RateLimitGuard`; test dwóch użytkowników jednego tenanta w `tests/unit/api/rate-limit.test.ts` | Czeka na decyzję |
| T31 | brak (S-30 jest poza `docs/plan-implementacji/`) | Przy opcji 2: plik `LICENSE` i pole `license` w `package.json`. Przy opcji 3: inne narzędzie w jobie `sast` (`.github/workflows/security.yml`) i bramka dopasowana do jego pliku SARIF | Czeka na decyzję. Opcja 1 to stan po zmianie `security-scans-in-ci` |
| T32 | brak (S-32 jest poza `docs/plan-implementacji/`) | `timeout-minutes: 140` na jobie `mutation` w `.github/workflows/mutation.yml` | Zrealizowane (2026-12-10) w zmianie `mutation-testing`: opcja 1 |
| T33 | 7.4, 11.8 | Przy opcji 1: brak poza zatrzymaniem strumienia przy canary (11.8) i kontraktem klienta w README (11.29). Przy opcji 2 albo 4: bufor albo zdarzenie `retract` w `ConversationsService` i `SseEvent` | Czeka na decyzję |

Pozostałe rekomendacje nie zmieniają planu albo czekają na pomiar.
