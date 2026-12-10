# Mapa OWASP LLM Top 10 w modelu zagrożeń — Plan Brief

> Full plan: `context/changes/llm-threat-model/plan.md`

## What & Why

`docs/THREAT-MODEL.md` dostaje mapę OWASP LLM Top 10 (2025). Każde ryzyko LLM01–LLM10 ma status, zabezpieczenie w kodzie, test i miejsce każdej luki w planie, w decyzjach albo w odrzuconych. Wycinek S-31 (MS-19). Ryzyko z roadmapy: dokument bez testów szybko się starzeje. Dlatego mapę i cytowane testy pilnuje test w `npm test`.

## Starting Point

Model zagrożeń z S-10 ma 14 zagrożeń z nazwami testów, ale nie odwołuje się do OWASP. Cytowanych nazw testów nie sprawdza nic, a ścieżki sprawdza tylko ręczne polecenie `grep`. Kod pokrywa LLM01, LLM02, LLM06 i LLM10. LLM03, LLM04, LLM05 i LLM09 są pokryte częściowo, a LLM07 (canary, zadanie 11.8) nie jest zrobiony.

## Desired End State

Sekcja „OWASP LLM Top 10 (2025)” ma dziesięć wierszy ze statusem `pokryte`, `częściowo` albo `luka`. Każda luka wskazuje zadanie `11.x`, punkt `T<n>` albo pozycję `R<n>`, które istnieją. Test `tests/unit/docs/threat-model.test.ts` blokuje PR, gdy zniknie ścieżka, nazwa testu, wiersz mapy albo wskazane miejsce luki.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) |
| --- | --- | --- |
| Pilnowanie dokumentu | Test Vitest w `npm test` | Ręczny `grep` nikt nie uruchamia, a test blokuje rozjazd w PR. |
| Co znaczy „pokryte” | Co najmniej jeden test z `npm test`; eval to dodatek | Job `evals` działa tylko przy `EVALS_ENABLED=true`, więc sam eval niczego dziś nie blokuje. |
| Małe luki bez decyzji | Nowe zadanie 11.29, kod w osobnej zmianie | Zgodne z intencją zmiany i z zasadą przeglądu źródła; mały PR dokumentów. |
| Kształt mapy | Tabela z odsyłaczami do wierszy tabeli zagrożeń | Jeden spis zagrożeń, bez powielania nazw testów w dwóch miejscach. |
| Cytat testu | Dosłowny tekst w pliku, nie tylko nazwa `it` | Dokument cytuje też przypadki `test.each` (np. „Status T-123456789”). |
| Odsyłacze w mapie | Pogrubiona nazwa wiersza tabeli zagrożeń, sprawdzana testem | Nazwa w „…” obok ścieżki `.test.ts` byłaby wzięta za nazwę testu (przegląd planu, F1). |
| Sprawdzanie testów dokumentu | Funkcje na tekście i czytniku plików, testy na próbkach z błędem | Celowe zepsucie bez ruszania prawdziwego dokumentu (przegląd planu, F2). |
| Blokada równoległej ingestion | Poza 11.29, ryzyko szczątkowe; w 11.29 tylko audyt `ingestion.completed` | Transakcja na operację adaptera nie daje prostej blokady, a wyścig to niezawodność, nie LLM04 (przegląd planu, F3). |
| Strumień `token` przed walidacją | Punkt T33 (rekomendacja: bez zmian, `final` jest źródłem prawdy) | Szybkość odpowiedzi kontra pewność treści to decyzja produktowa. |

## Scope

**In scope:**
- `tests/unit/docs/threat-model.test.ts`: ścieżki, cytowane nazwy testów, kompletność mapy i istnienie miejsc luk.
- Poprawki nieaktualnych cytatów w `docs/THREAT-MODEL.md`.
- Nowe wiersze tabeli zagrożeń (LLM03, LLM04, LLM05, LLM07, LLM08, LLM09), sekcja mapy, dwa ryzyka szczątkowe.
- Zadanie 11.29, punkt T33, sekcja 12 z R64–R66 w `REJECTED.md`, wpis w `ZRODLA.md`, opis w `README.md`.

**Out of scope:**
- Zamykanie luk w kodzie (11.29 w osobnej zmianie), canary (11.8, S-17), klient MCP (11.15, S-21).
- Włączenie `EVALS_ENABLED`, zmiany w CI, `vitest.config.ts` i `tools/code-reviewer/`.
- OWASP Top 10 dla aplikacji webowych i OWASP Agentic.

## Architecture / Approach

Najpierw test, potem dokumenty, które on pilnuje. Faza 1 sprawdza obecny dokument i poprawia cytaty. Faza 2 tworzy miejsca na luki, bo mapa się do nich odwołuje. Faza 3 dopisuje wiersze zagrożeń i mapę, a test dostaje reguły mapy: najpierw FAIL bez sekcji, potem PASS. Test czyta pliki z `REPO_ROOT` (`tests/support/import-graph.ts`). Cytat należy do pierwszej ścieżki `.test.ts` albo `.contract.ts` po nim w tej samej linii.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Test spójności | Test ścieżek i nazw testów; poprawione cytaty | Cudzysłów, który nie jest nazwą testu, stoi przed ścieżką testu i daje fałszywy błąd: poprawić zdanie |
| 2. Miejsca na luki | 11.29, T33, R64–R66, źródło OWASP | 11.29 za ogólne, żeby wykonać bez pytań |
| 3. Mapa OWASP | Sekcja LLM01–LLM10, nowe wiersze, reguły mapy w teście | Status „pokryte” nadany na wyrost; nazwy testów przepisane z pamięci zamiast z plików |

**Prerequisites:** S-05 i S-06 zrobione (są). Gałąź `plan/llm-threat-model` dla planu, potem `llm-threat-model` dla implementacji.
**Estimated effort:** ~1 sesja, 3 fazy, głównie dokumenty i jeden plik testu.

## Open Risks & Assumptions

- Zakładamy, że OWASP Top 10 for LLM Applications 2025 jest aktualną wersją listy. Nowsza wersja zmienia numerację i wymaga przeglądu mapy.
- Reguła przypisania cytatu do pliku może wymusić przeredagowanie kilku zdań w istniejącej tabeli.
- LLM08 ma status „pokryte” (izolacja tenantów), choć filtr ról na dokumentach (T4) jest otwarty. Status opisuje zakres szablonu, a T4 zostaje w kolumnie luki.

## Success Criteria (Summary)

- Recenzent w 2 minuty widzi, które ryzyka OWASP są otwarte i gdzie leży ich rozwiązanie.
- Zmiana nazwy cytowanego testu albo usunięcie wiersza mapy daje czerwone `npm test`.
- Każda luka z mapy ma istniejące miejsce: zadanie 11.x, T albo R.
