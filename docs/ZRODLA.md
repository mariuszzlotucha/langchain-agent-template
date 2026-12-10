# Źródła

Data: 2026-11-27, aktualizacja 2026-12-10.

Ten dokument wymienia źródła, z których korzystały analizy w `docs/` i plan implementacji. Szczegóły i wnioski są w dokumentach podanych w kolumnie „Gdzie użyte”. Ścieżki dokumentów są względne wobec `docs/`. Analizy, których wnioski są już rozdzielone, leżą w `docs/archive/` (sekcja 9).

---

## 1. Repozytoria z ćwiczeń z książki

Ścieżki są względne wobec katalogu `ksiażki/`.

| Źródło | Zakres | Gdzie użyte |
|---|---|---|
| `langchainjs-app` (Express, rozdziały 3–13) | Commity do `f5aa3fb` („roz 13”), w porównaniu trzech repozytoriów kod od `77d1a5d` | `archive/OCENA-I-DOBRE-PRAKTYKI.md`, `PORÓWNANIE-TRZECH-REPO.md`, `archive/PORÓWNANIE-LANGCHAINJS-APP-I-PRODUCTION-AI-AGENT.md`, `LANGGRAPH-I-LANGSMITH.md` |
| `production-ai-agent` (Fastify, pgvector, rozdziały 2–11) | Commity do `e360d88` („roz 11”) i nieśledzony katalog `src/prompts/` | Te same dokumenty |
| `support-operations-agent` | Całe repozytorium. Rozwinięcie `production-ai-agent`, bez gita | `PORÓWNANIE-TRZECH-REPO.md`, `LANGGRAPH-I-LANGSMITH.md` |

## 2. Pozostałe projekty z `~/code/langchain nauka`

Ocena wszystkich folderów jest w `archive/OCENA-LANGCHAIN-NAUKA.md`.

| Grupa | Projekty |
|---|---|
| Najbliższe produkcji | `order-agent-core`, `agents-app-nest-react`, `github-mcp-server`, `leocode landing-page-agent`, `skill-workshop` |
| Aplikacje z kursu | `0 hello_agent_complete`, `1 json_structured_output_complete`, `2 search_tool_langchain_complete`, `3 light_rag_complete`, `4 langgraph_task_manager_agent_complete`, `5 policy_agent_with_vector_db_complete` |
| Kursy LangChain Academy | `lca-deepagents`, `lca-langchainV1-essentials`, `lca-langgraph-essentials`, `course_llm_agent_apps_with_langchain_and_langgraph` |
| Mniejsze projekty i pliki | `garmin-agent`, `weather-agents`, `langchain-test`, `lnc1`, `mcp-nauka/mcp-eden`, luźne pliki, `Prezentacje/wszystkie-moduly.md`, `agentic-ai-full-course` |

## 3. Zewnętrzne repozytoria na GitHubie

| Źródło | Co wzięto | Gdzie użyte |
|---|---|---|
| [Hendrixer/agents-v2](https://github.com/Hendrixer/agents-v2) | Koncepcje bez LangChain: wskaźnik zużycia kontekstu, evale, design doki (OpenSpec) | `archive/DO-ZROBIENIA-WZGLĘDEM-OGŁOSZENIA-AI-ENGINEER.md` (sekcja 2b), zadanie 11.12, `REJECTED.md` (R8–R13), T12 |
| [Hendrixer/ai-engineering-fundamentals](https://github.com/Hendrixer/ai-engineering-fundamentals) | Lekcje 4–8: evale regression i capability, pass^k, commit w metadanych, prompt podsumowania, ocena kategoryczna, przykłady w opisach narzędzi | Zadanie 11.23, T8, T17–T21, `REJECTED.md` (R27–R30) |
| [sgoldfarb2-fem/practical-ai-agents-code-exercise](https://github.com/sgoldfarb2-fem/practical-ai-agents-code-exercise) | Taksonomia wzorców: workflow kontra agent, evaluator-optimizer, plan-and-execute, dispatcher, supervisor, swarm | Zadanie 11.22 (`docs/WZORCE-AGENTOWE.md`), T22, `REJECTED.md` (R24, R31–R33) |
| [Hendrixer/harness-engineering](https://github.com/Hendrixer/harness-engineering) (commit `61f1a0c`) | Lekcje 1–7: komunikat po odrzuceniu, wznowienie tylko w tej samej wersji kodu, limit czasu zatwierdzenia, Code Mode, trwałe wykonanie, handoff a najmniejsze uprawnienia | Zadanie 11.24, ustalenia 49 i 50, T23, `REJECTED.md` (R34–R38) |
| [Hendrixer/background-agents](https://github.com/Hendrixer/background-agents) (commit `0ea35da`) | Lekcje 1–6 i capstone: ponowienie ze stałym identyfikatorem zwraca zapisany wynik, warunek wstępny u właściciela efektu, zatwierdzenie jako uprawnienie o zakresie, pakiet decyzji, osobna ocena skutku, przebiegu i granicy człowieka, zdarzenie jako dzwonek | Zadania 11.25 i 11.26, ustalenie 51, T23, T24, `REJECTED.md` (R39–R41) |
| [mariuszzlotucha/streak-board](https://github.com/mariuszzlotucha/streak-board) | CI/CD i code review: job `changes`, akcje przypięte do SHA, doradczy przegląd Claude'a na etykietę z promptem z gałęzi bazowej, Dependabot. Bramka `ai-review` (commit `730372f`): recenzent `packages/code-reviewer/` na AI SDK 7 z testami, evale promptfoo, `review.yml`, akcja `ai-reviewer` i helper `tests/helpers/workflow-steps.ts` do testów kroków workflow | `.github/workflows/ci.yml`, `.github/workflows/claude-review.yml`, `.claude/review/claude-review.md`, `.github/dependabot.yml`, `tools/code-reviewer/` (z `evals/` i `tests/helpers/workflow-steps.ts`), `.github/workflows/review.yml`, `.github/actions/ai-reviewer/action.yml`, zadanie 11.28, T25, `REJECTED.md` (R60–R63) |

## 4. Ogłoszenia o pracę

| Źródło | Gdzie użyte |
|---|---|
| Ogłoszenie „AI Engineer”, wklejone 2026-11-26, bez adresu. Punkt o doświadczeniu w ochronie zdrowia usunięty przed wklejeniem. | `archive/DO-ZROBIENIA-WZGLĘDEM-OGŁOSZENIA-AI-ENGINEER.md`, sekcje 1–3 |
| Drugie ogłoszenie, wklejone 2026-11-26, bez adresu | Ten sam dokument, sekcja 2a |

## 5. Dokumentacja

| Źródło | Gdzie użyte |
|---|---|
| [LangChain JS: migracja do v1](https://docs.langchain.com/oss/javascript/migrate/langchain-v1) | `archive/OCENA-LANGCHAIN-NAUKA.md` (sekcja 9), plan |
| [LangChain JS: modele](https://docs.langchain.com/oss/javascript/langchain/models) | Jak wyżej |
| [LangChain JS: wbudowane middleware](https://docs.langchain.com/oss/javascript/langchain/middleware/built-in) | Jak wyżej |
| [LangChain JS: structured output](https://docs.langchain.com/oss/javascript/langchain/structured-output) | Jak wyżej |
| [LangChain JS: pamięć krótkoterminowa](https://docs.langchain.com/oss/javascript/langchain/short-term-memory) | Jak wyżej |
| [LangChain JS: retrieval](https://docs.langchain.com/oss/javascript/langchain/retrieval) | `archive/OCENA-I-DOBRE-PRAKTYKI.md` |
| [LangSmith: usage and billing](https://docs.langchain.com/langsmith/usage-and-billing) | T7, T8 |
| [LangChain Support: automatyczne przedłużanie retencji trace](https://support.langchain.com/articles/3206725817-why-are-my-traces-being-automatically-upgraded-to-extended-retention) | T7, T8 |
| [ParadeDB: stemming (aktualna)](https://docs.paradedb.com/documentation/token-filters/stemming) | T1 |
| [ParadeDB: token filters (starsza)](https://docs.paradedb.com/legacy/indexing/token-filters) | T1 |
| [OWASP Top 10 for LLM Applications 2025](https://genai.owasp.org/llm-top-10/): kategorie LLM01–LLM10 jako oś mapy zagrożeń | `THREAT-MODEL.md` (sekcja „OWASP LLM Top 10 (2025)”), zadanie 11.29, T33, `REJECTED.md` (sekcja 12, R64–R66) |

## 6. Kod pakietów i próby

Ustalenia z weryfikacji w planie (tabele „Ustalenia z weryfikacji”) podają plik i linię albo opis próby.

| Źródło | Wersja | Gdzie użyte |
|---|---|---|
| `langchain` (`node_modules`), m.in. `dist/agents/middleware/summarization.js`, `hitl.js`, `hitl.d.ts`, `toolCallLimit.js` | 1.6.6 | Ustalenia w planie, m.in. 47 i 49–51 |
| `@langchain/core` | 1.4.1 | Ustalenia w planie |
| `@langchain/langgraph`, `@langchain/langgraph-checkpoint-postgres` | 1.7.4, 1.1.4 | Ustalenia w planie |
| `langsmith` (`lib/client.d.mts`, `lib/client.mjs`) | 0.12.0 | Ustalenia 16, 44 i 48 |
| `@langchain/mcp-adapters`, `@modelcontextprotocol/server`, `@modelcontextprotocol/client` (pliki `.d.ts` z `npm pack`) | 2.0.3, 2.4.0, 2.4.0 | Ustalenie 43 |
| `prom-client` (`npm view`) | 15.1.3 | Ustalenie 45 |
| Obraz Dockera `pgvector/pgvector:pg17` | PostgreSQL 17.12 | Ustalenie 39, zadanie 11.6 |
| Node.js | 24.21.0 | Ustalenie 46 i próby z prototypami |

## 7. Przepisy

Użyte w propozycji T7. Wymaga potwierdzenia przez dział prawny.

| Źródło | Co |
|---|---|
| Ustawa o rachunkowości, art. 74 | Okres przechowywania dowodów księgowych |
| RODO, art. 12 ust. 3 | Miesięczny termin odpowiedzi na żądanie |
| RODO, art. 17 ust. 3 lit. b i e | Wyjątki od prawa do usunięcia danych |
| RODO, motyw 26 | Dane spseudonimizowane to nadal dane osobowe |

## 8. Narzędzia pracy

| Narzędzie | Do czego | Gdzie opisane |
|---|---|---|
| Skille 10x (`10x-*` w `~/.claude/skills`) | Proces zmiany: `/10x-new`, `/10x-plan`, `/10x-implement`, `/10x-impl-review`, `/10x-archive`; katalog `context/` | `CLAUDE.md`, `docs/PRACA-Z-10X.md`, zadanie 11.22 (`AGENTS.md`) |
| Cezar i skille Open Mercato (`om-*`) | Wycofane 2026-12-03, zastąpione skillami 10x. Ślad zadania 0.1: `context/archive/architecture-boundary-tests/` | — |

## 9. Analizy w `docs/` i ich miejsce w planie

Ponowny przegląd z 2026-12-03 sprawdził, czy każdy wniosek z tych analiz ma miejsce w planie, w `REJECTED.md` albo w `TO-BE-DISCUSSED.md`. Dokumenty z kolumną „Archiwum” nie są już aktualizowane. Ich numery sekcji i punktów zostają, bo powołują się na nie plan, R14–R23 i punkty T.

| Dokument | Stan | Co wzięto | Gdzie użyte |
|---|---|---|---|
| `archive/OCENA-I-DOBRE-PRAKTYKI.md` | Archiwum | Konfiguracja, fabryki modeli, narzędzia z uprawnieniami, retrieval, ponawianie, techniki RAG z sekcji 7.1, jednostka `timeout` (11.2.3), sędzia z uzasadnieniem przed werdyktem, limity czasu własnych wywołań | Etapy 0–5, zadania 1.1, 11.12, 11.27, R14–R22, `REJECTED.md` sekcja 10 (R44–R52) |
| `archive/OCENA-LANGCHAIN-NAUKA.md` | Archiwum | Sekcja 6 (p. 1–32), zasady z sekcji 5.7, migracja do v1 (sekcja 9), ścieżki przez `fileURLToPath`, `noConsole`, ścisły `tsconfig`, cache w obrazie | Zadania 5.3, 7.4, 11.5, 11.8, 11.13–11.15, 11.22, 11.27, ograniczenia globalne etapu 11, R23, R53, R54, T9, T12, T14 |
| `archive/DO-ZROBIENIA-WZGLĘDEM-OGŁOSZENIA-AI-ENGINEER.md` | Archiwum | Braki względem dwóch ogłoszeń i `agents-v2`, z tabelą statusu w sekcji 4 | Etap 11, zadanie 11.12 (podział tokenów wejścia i porównanie przed i po), R1–R13, T1–T16 |
| `archive/PORÓWNANIE-LANGCHAINJS-APP-I-PRODUCTION-AI-AGENT.md` | Archiwum | Przegląd z 2026-11-21: SSE i rozłączenie, cytowania, kontrola dostępu w zapytaniu, idempotencja, retry, przycinanie historii, pola jednego biegu, SQL z parametrami | Etap 10, ustalenia 13 i 23–29, ograniczenia globalne etapu 11, R42, R43, T4 |
| `archive/NESTJS.md` | Archiwum | Warstwa HTTP w Nest, opcje A i B, lista zmian w narzędziach (z poprawkami w sekcji 5) | ADR 0001, zadanie 7.1, ustalenia 9–13, R56 |
| `LANGGRAPH-I-LANGSMITH.md` | Aktywny | Uzasadnienie praktyk LangGraph i LangSmith (sekcja 3) | Etapy 4–6, zadanie 1.2, Odstępstwa |
| `PORÓWNANIE-TRZECH-REPO.md` | Aktywny | Siedem kroków z sekcji 7 | Ograniczenia globalne, etap 4, zadania 7.3, 7.5, 10.2 i 10.5, Odstępstwa |
