# Zasady pracy w tym repozytorium

## Narzędzia

- **Skille 10x** (`10x-*`): proces od zmiany przez plan, implementację i przegląd do archiwum. Ślad pracy w `context/` (`changes/`, `archive/`, `foundation/`). Gdy nie wiadomo, co dalej, zacznij od `/10x-status`.
- Kolejność kroków i nazwy zmian: `docs/PRACA-Z-10X.md`.
- Przegląd kodu: `/10x-impl-review` razem z `CODE_REVIEW.md`.

## Przegląd nowego źródła

Gdy dostajesz nowe źródło do porównania z projektem (repozytorium, ogłoszenie o pracę, artykuł, dokumentację), każdy wniosek z przeglądu trafia do jednego z trzech miejsc:

1. **Plan** (`docs/PLAN-IMPLEMENTACJI.md`): to, co warto zrobić i nie wymaga decyzji. Dopisz do istniejącego zadania etapu 11 albo dodaj nowe zadanie z plikami, interfejsami, testami i commitem, w tej samej konwencji co reszta etapu.
2. **Do decyzji** (`docs/TO-BE-DISCUSSED.md`): to, co zależy od decyzji produktowej, prawnej, budżetowej albo od pomiaru. Nowy punkt `T<n>` ma pytanie, kontekst, opcje i rekomendację z częściami **Wybór**, **Dlaczego**, **Zmiana w planie** i **Wrócić, gdy**. Dopisz wiersz do tabeli podsumowania i do tabeli zmian w planie.
3. **Odrzucone** (`docs/REJECTED.md`): to, czego nie robimy. Nowa sekcja dla źródła i pozycje `R<n>` z kolumnami „Pozycja”, „Dlaczego nie”, „Kiedy wrócić”.

Źródło dopisz do `docs/ZRODLA.md`: co z niego wzięto i gdzie to użyte (zadania, `T<n>`, `R<n>`).

Przegląd jest skończony, gdy każdy wniosek ma swoje miejsce w jednym z trzech plików, a źródło jest w `docs/ZRODLA.md`. Koncepcje, które projekt już ma, odnotuj w sekcji źródła w `REJECTED.md` jednym zdaniem z odnośnikiem do zadania albo pozycji, która je pokrywa.
