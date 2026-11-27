# Zgodność wsteczna

Ten plik wymienia powierzchnie, które inne systemy, dane albo czekające zatwierdzenia traktują jako kontrakt. Skille przeglądu sprawdzają zmiany względem niego, a skille implementacji ostrzegają, gdy zmiana go łamie.

Stan na 2026-11-27: kodu jeszcze nie ma. Powierzchnie pochodzą z `docs/PLAN-IMPLEMENTACJI.md` i obowiązują od zadania, które je tworzy. Przed pierwszym wydaniem zmiany są dozwolone, ale PR i tak opisuje każdą zmianę kontraktu.

## Powierzchnie

| Powierzchnia | Gdzie | Zmiana łamiąca | Wymagana ścieżka |
|---|---|---|---|
| API HTTP `/v1/...` | `src/api/` (etap 7) | usunięcie albo zmiana nazwy trasy, pola odpowiedzi lub kodu błędu; nowe pole wymagane w żądaniu; zmiana statusu HTTP dla kodu z `HTTP_STATUS` | nowe pola tylko opcjonalne; usunięcie przez nową wersję trasy (`/v2`) i okres przejściowy z ostrzeżeniem w opisie PR |
| Zdarzenia SSE rozmowy | zadanie 7.4 | zmiana nazwy zdarzenia albo kształtu danych | nowe zdarzenia i pola dodawane; klienci ignorują nieznane |
| Kody błędów `AppErrorCode` | `src/errors/app-error.ts` (zadanie 0.3) | usunięcie kodu albo zmiana jego statusu | nowy kod zamiast zmiany istniejącego |
| Zmienne środowiskowe | `src/config/env.ts` (zadanie 0.2) | usunięcie, zmiana nazwy, zmiana typu albo domyślnej wartości | nowa zmienna obok starej, stara czytana do kolejnego wydania; wpis w `.env.example` |
| Schemat bazy | `src/memory/migrations.ts` (etap 4 i dalej) | edycja istniejącej migracji; usunięcie kolumny albo tabeli w tej samej migracji, która dodaje zamiennik | tylko nowe migracje; usuwanie w osobnej migracji po wydaniu, które przestało czytać dane |
| Checkpointy LangGraph | `PostgresSaver` (zadanie 4.1) | zmiana nazwy węzła, pola stanu albo schematu stanu grafu z czekającymi przerwaniami | nowe pola stanu opcjonalne; zmiana nazwy węzła tylko z obsługą starych wątków do końca retencji rozmów |
| Schematy narzędzi z `APPROVAL_POLICY` | `src/tools/`, `src/agents/support/approval-policy.ts` | usunięcie pola albo zmiana typu w narzędziu, którego wywołanie może czekać na zatwierdzenie | nowe pola opcjonalne albo z wartością domyślną; inaczej nowe narzędzie pod nową nazwą; fixture w `tests/fixtures/pending-approvals/` (zadanie 11.24) |
| Identyfikatory wątków | `threadIds.*` (zadanie 2.3) | zmiana formatu `thread_id` | nowy format tylko dla nowych rozmów, odczyt starych bez zmian |
| Zdarzenia audytu | `AuditEvent` (zadania 2.2 i 10.2) | usunięcie typu zdarzenia albo pola `details`, zmiana znaczenia pola | nowe typy i pola dodawane; audyt jest przechowywany latami (T7) |
| Wersje promptów | `src/prompts/registry.ts`, `prompts.lock.json` (zadanie 11.5) | zmiana treści promptu bez podniesienia wersji | podniesienie wersji i `npm run prompts:lock` |
| Indeks wektorowy | `INDEX_VERSION` (zadanie 11.4) | zmiana modelu embeddingów, wymiaru albo chunkera bez nowej wersji indeksu | nowa wersja indeksu, ingestion, potem przełączenie |
| Serwer MCP | zadanie 11.14 | usunięcie albo zmiana nazwy narzędzia lub jego schematu | nowe narzędzia i opcjonalne pola dodawane |
| Skrypty `npm` | `package.json` | usunięcie albo zmiana nazwy skryptu używanego w CI, w `AGENTS.md` albo w `.ai/agentic.config.json` | zmiana we wszystkich miejscach w tym samym PR |

## Zasada ogólna

Zmiana łamiąca bez ścieżki z tabeli to uwaga `blocker` w przeglądzie (`CODE_REVIEW.md`, sekcja 3).
