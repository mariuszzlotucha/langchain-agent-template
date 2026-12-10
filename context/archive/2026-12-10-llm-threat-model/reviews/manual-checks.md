# Sprawdzenia ręczne: llm-threat-model

Wykonane 2026-12-10 na gałęzi `llm-threat-model` po commicie `f5f5108`, przed `/10x-impl-review`. Każdą zmianę dokumentu cofnąłem przez `git checkout -- docs/THREAT-MODEL.md`.

## 1.4 Komunikat błędu wskazuje nazwę i plik

Krok 1 z Manual Testing Steps. W `docs/THREAT-MODEL.md` zmieniłem cytat „search of tenant t2 does not see chunks of t1” na „… does NOT see …” (wiersz tabeli zagrożeń i wiersz LLM08 mapy).

```text
$ npx vitest run --project unit tests/unit/docs/threat-model.test.ts
+   "docs/THREAT-MODEL.md:56: test „search of tenant t2 does NOT see chunks of t1” is not in tests/support/contracts/vector-index.contract.ts",
+   "docs/THREAT-MODEL.md:72: test „search of tenant t2 does NOT see chunks of t1” is not in tests/support/contracts/vector-index.contract.ts",
      Tests  1 failed | 23 passed (24)
```

Wynik: zgodny z planem. Komunikat podaje linię dokumentu, cytowaną nazwę i plik testu. Obie linie z błędem są w jednym komunikacie, więc poprawka nie wymaga szukania.

## 3.5 (kroki 2 i 3) Mapa prowadzi do miejsca każdej luki

Krok 2. W wierszu LLM07 mapy zmieniłem `11.8` na `11.99`.

```text
$ npx vitest run --project unit tests/unit/docs/threat-model.test.ts
+   "docs/THREAT-MODEL.md:71: LLM07: 11.99 has no \"## Zadanie 11.99:\" in docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md",
      Tests  1 failed | 23 passed (24)
```

Wynik: zgodny z planem. Test wskazuje ryzyko, brakujące zadanie i plik planu.

Krok 3. Sekcję „OWASP LLM Top 10 (2025)” przeczytałem jak recenzent. Akapit wstępu definiuje trzy statusy. Kolumna „Luka” daje otwarte pozycje bez czytania reszty dokumentu:

| Ryzyko | Status | Luka |
|---|---|---|
| LLM03 Supply Chain | częściowo | 11.29, R64, R65 |
| LLM04 Data and Model Poisoning | częściowo | T3, T15, 11.29, R66 |
| LLM05 Improper Output Handling | częściowo | T33, 11.29 |
| LLM07 System Prompt Leakage | luka | 11.8 |
| LLM09 Misinformation | częściowo | T8, T33 |

Każdy odsyłacz prowadzi do istniejącego zadania (11.8, 11.29), punktu T (T3, T8, T15, T33) albo pozycji R (R64–R66), a test pilnuje, że one istnieją. Odczytanie otwartych ryzyk i miejsc ich rozwiązania zajmuje poniżej 2 minut.

Wynik: zgodny z planem.

## 2.6 Zadanie 11.29 da się wykonać bez pytań

Przeczytałem `## Zadanie 11.29: Luki z mapy OWASP LLM Top 10` w `docs/plan-implementacji/etap-11-uzupelnienia-ogloszenia.md`. Zadanie ma pliki (Create, Modify), interfejsy (Consumes, Produces ze stałymi, sygnaturami i kształtem zdarzenia audytu), zasady dla każdej z pięciu części, kroki 1–6 z testem dla każdej części, sprawdzenie ręczne z bazą i commit. Wpisane symbole istnieją w kodzie: `createSupportTools`, `SUPPORT_ANSWER_TOOL`, `APPROVAL_POLICY`, `loadSteps`, `InMemoryAuditLog`, `hmacId`. Zadanie samo rozstrzyga, czego dotąd nie było w kodzie: brak liczników `sourcesAdded` i `sourcesChanged` w `IngestReport` oraz źródło aktora (`--actor` z `hmacId`).

Wynik: zgodny z planem.

## 2.7 T33 ma pełny format punktu T

`## T33. Strumień tokenów przed walidacją odpowiedzi` w `docs/TO-BE-DISCUSSED.md` ma: **Pytanie**, **Kontekst** (źródło, `sse-event.ts`, `finalize.ts`, zadanie 11.8, R22), cztery **Opcje** i **Rekomendację** z podpunktami **Wybór**, **Dlaczego**, **Zmiana w planie** i **Wrócić, gdy**. Wiersz T33 jest w tabeli podsumowania i w tabeli „Zmiany w planie po przyjęciu rekomendacji” (`grep -c "^| T33 |"` = 2).

Wynik: zgodny z planem.
