# Szkic kamienia milowego M-2

Data: 2026-12-03.

Szkic zakresu na drugi kamień milowy. Mapa drogowa (`context/foundation/roadmap.md`) ma naraz tylko jeden otwarty kamień milowy, a otwarty jest M-1. Dlatego M-2 czeka tutaj.

Gdy wszystkie elementy M-1 będą `done`, uruchom `/10x-roadmap`. Skill zamknie M-1. Na pytanie o źródła wybierz „Inne dokumenty” i podaj ten plik razem z `docs/PLAN-ALTERNATYWNY.md`. Kotwice i wycinki poniżej przejdą wtedy do `roadmap.md` z pełnymi polami (Parallel with, Blockers, Unknowns, Risk).

## Kamień milowy

**M-2: Agent gotowy do produkcji** (`production-ready-agent`)

- **Intent:** agent z M-1 zostaje odporny na awarie, mierzalny, bezpieczny wobec treści z zewnątrz i gotowy do wdrożenia z obrazu.
- **Source materials:** `docs/PLAN-ALTERNATYWNY.md`, etapy 11–18. Szczegóły techniczne: zadania z `docs/PLAN-IMPLEMENTACJI.md` w kolumnie „Zadania w głównym planie”.
- **Zasady z M-1 obowiązują dalej:** bez testów (bramka `npm run typecheck && npm run lint`, sprawdzenie przez `curl`) i jeden dostawca modelu.
- **Scope anchors:**
  - MS-11: Odporność na awarie: circuit breaker i budżety tokenów (etap 11).
  - MS-12: Ewaluacje z datasetem w LangSmith (etap 12).
  - MS-13: Wersje promptów i indeksu, `GET /v1/ready` (etap 13).
  - MS-14: Lepszy retrieval: podział po nagłówkach, hybryda, rerank (etap 14).
  - MS-15: Bezpieczeństwo treści: dokumenty jako dane, zwrot tylko na polecenie pracownika (etap 15).
  - MS-16: Subagent badawczy, serwer i klient MCP (etap 16).
  - MS-17: Metryki, zdarzenie `usage`, feedback, dashboard (etap 17).
  - MS-18: Retencja danych, Docker, CI/CD, Studio, dokumentacja (etap 18).

## Wycinki (szkic)

Numeracja kontynuuje M-1. Prerequisites z prefiksem M-1 (`S-01`–`S-10`, `F-01`, `F-02`) będą `done` przed otwarciem M-2.

| ID   | Change ID                   | Outcome (user can …)                                                          | Prerequisites    | Kotwica | Zadania w głównym planie |
| ---- | --------------------------- | ----------------------------------------------------------------------------- | ---------------- | ------- | ------------------------ |
| S-11 | model-circuit-breaker       | pracownik przy dłuższej awarii modelu od razu dostaje `UPSTREAM_UNAVAILABLE`  | S-10             | MS-11   | 11.10                    |
| S-12 | token-budgets               | zespół ma limit tokenów na bieg i na dzień tenanta                            | S-04, S-09       | MS-11   | 11.1, 11.11              |
| S-13 | eval-runs                   | zespół uruchamia `npm run evals` i widzi wyniki w eksperymentach LangSmith    | S-05, S-06, S-08 | MS-12   | 8.1, 8.2, 10.8           |
| S-14 | prompt-and-index-versions   | zespół widzi wersję promptu w trace'ach, a instancja bez indeksu nie przyjmuje ruchu | S-05, S-08 | MS-13   | 11.4, 11.5               |
| S-15 | heading-chunks-and-hybrid   | pracownik znajduje fragment po nazwie własnej albo kodzie błędu               | S-14             | MS-14   | 11.6, 11.7               |
| S-16 | rerank-with-fallback        | pracownik dostaje trafniejsze źródła, a awaria rerankera nie psuje odpowiedzi | S-15             | MS-14   | 11.9                     |
| S-17 | documents-as-data           | dokument z ukrytym poleceniem nie zmienia zachowania agenta ani nie wycieka prompt | S-05        | MS-15   | 11.8                     |
| S-18 | employee-instructed-refund  | zwrot bez zatwierdzenia wykonuje się tylko na polecenie pracownika z kwotą i ticketem | S-06     | MS-15   | 11.15 (część o zwrocie)  |
| S-19 | research-subagent           | pracownik dostaje odpowiedź na złożone pytanie zebraną przez subagenta        | S-05             | MS-16   | 11.13                    |
| S-20 | mcp-server                  | zewnętrzny klient MCP przeszukuje bazę wiedzy                                 | S-05             | MS-16   | 11.14                    |
| S-21 | mcp-client                  | agent używa narzędzi z zewnętrznego serwera MCP, a zwrot po ich wyniku czeka na zgodę | S-18      | MS-16   | 11.15                    |
| S-22 | metrics-and-usage           | zespół czyta `/metrics`, a pracownik widzi zużycie tokenów w strumieniu       | S-03             | MS-17   | 11.3, 11.12              |
| S-23 | user-feedback               | pracownik ocenia odpowiedź, a ocena trafia do LangSmith                       | S-08             | MS-17   | 11.16                    |
| S-24 | dashboard-alerts-runbook    | zespół ma dashboard w Grafanie, alerty i runbook                              | S-22             | MS-17   | 11.20                    |
| S-25 | data-retention              | pracownik usuwa rozmowę, a stare dane znikają same po okresie retencji        | S-04             | MS-18   | 11.17                    |
| S-26 | docker-and-cicd             | zespół wdraża obraz z GHCR uruchamiany samymi zmiennymi środowiskowymi        | F-01             | MS-18   | 10.9, 11.21              |
| S-27 | studio-and-agents-md        | zespół otwiera grafy w LangGraph Studio, a agent piszący kod czyta `AGENTS.md` | S-07            | MS-18   | 9.1, 9.2, 11.22          |

## Do rozstrzygnięcia przy otwieraniu M-2

- S-13: evale to nie testy jednostkowe, ale zasada „bez testów” z M-1 może obejmować też bramkę evali w CI. Do decyzji: czy evale mają blokować PR (zadanie 8.3).
- S-26: zadanie 11.21 dodaje do CI joby testowe, które przy zasadzie „bez testów” trzeba pominąć albo wyłączyć.
