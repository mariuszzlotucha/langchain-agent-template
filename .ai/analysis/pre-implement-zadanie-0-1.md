# 🔍 Analiza przed implementacją: Zadanie 0.1 — Test architektury i podział testów

**Readiness: conditional** — zadanie da się zacząć, ale bez doprecyzowania, które formy importu łapie `listImports`, test architektury może przepuszczać naruszenia granic (np. import wieloliniowy), a reguły z Global Constraints zostałyby sprawdzane tylko częściowo.

Spec: `docs/PLAN-IMPLEMENTACJI.md`, sekcja „Zadanie 0.1” (linie 204–289) · audyt 2026-11-27 względem `BACKWARD_COMPATIBILITY.md`, szablon wbudowany (brak `paths.specTemplate`).

## 📋 Readiness gate

| # | Item | Result | Evidence / fix |
|---|------|--------|----------------|
| R1 | Declared status | ✅ | Plan nie ma pola statusu, a żaden szablon go nie wymaga. Zapisane jako luka Important poniżej. |
| R2 | No blocking open questions | ✅ | Zadanie 0.1 nie ma otwartych pytań. Punkty T1–T24 w `docs/TO-BE-DISCUSSED.md` go nie dotyczą. |
| R3 | Traceability | ✅ | Każda reguła z Global Constraints („Granice modułów”) ma test z dokładnym komunikatem w Step 2. Wyrocznia: `npm test` → PASS, 6 testów (5 w `findViolations` i 1 w `repository`). |
| R4 | Contracts defined | ✅ | Interfejsy `ImportRule`, `ARCHITECTURE_RULES`, `listImports`, `findViolations`, `readSourceFiles` mają sygnatury. Format komunikatów jest podany w Step 4. |
| R5 | Phases are deliverable | ✅ | Kroki 1–6 z poleceniem i oczekiwanym wynikiem (FAIL, potem PASS). Brak zależności od innych zadań. |
| R6 | Grounded in the codebase | ✅ | `vitest.config.ts` i skrypty `test`, `test:watch` istnieją (Modify się zgadza). `vitest` 5.1.1 w `node_modules` ma `projects?: TestProjectConfiguration[]`. `tsconfig.json` obejmuje `tests`. `tests/support/` nie istnieje (Create się zgadza). `src/` zawiera tylko `.gitkeep`, więc test `repository` przejdzie na pustym kodzie. ADR 0001 istnieje i ma status „przyjęta”. |

## 💥 Backward compatibility

Zadanie dotyka jednej powierzchni z `BACKWARD_COMPATIBILITY.md`: **skrypty `npm`**. `test` zostaje (zmienia zakres na projekt `unit`), dochodzi `test:integration`, `test:watch` zostaje. Żaden skrypt nie znika ani nie zmienia nazwy, a `npm test` w CI (`.github/workflows/ci.yml`) i w `.ai/agentic.config.json` dalej działa. Brak naruszenia. Testy integracyjne trafią do CI w zadaniu 4.1, Step 6.

## 📝 Spec completeness

| Section | Missing / incomplete | Impact | What to add |
|---------|----------------------|--------|-------------|
| Edge Cases | Brak listy form importu, które `listImports` musi łapać poza czterema wymienionymi | Implementacja na prostym regexie przepuści naruszenia, a test `repository` nadal będzie zielony | Patrz luka Important 1 |
| Status | Brak pola statusu w planie | Skille `om-*` nie odróżnią zadania gotowego od szkicu | Patrz luka Important 2 |

Sekcje TLDR, Problem Statement, Architecture i Risks wbudowanego szablonu nie mają odpowiedników w zadaniu. Uzasadnienie jest w Global Constraints i ADR 0001, więc dla zadania tej wielkości to nie jest luka.

## 🔍 Repo-rule compliance

Brak naruszeń. Sprawdzone względem Global Constraints (ESM i `.js` w importach, Biome `noExplicitAny` i `noNonNullAssertion` także w testach, „Testy importują kod produkcyjny”), `CODE_REVIEW.md` sekcja 2 („Granice modułów”, „Testy”) i README zasada 8.

## ⚠️ Risks

| Risk | Level | Impact | Mitigation |
|------|-------|--------|------------|
| Fałszywie ujemne wyniki skanera importów (import wieloliniowy, `import type`, `export * from`, `require`) | Medium | Naruszenie granicy przechodzi przez bramkę bez sygnału | Testy jednostkowe dla każdej formy z luki Important 1 |
| `forbiddenText` `\bAnnotation\b` łapie też komentarze i stringi w `src/graphs/` | Low | Fałszywy alarm, np. komentarz „nie używaj Annotation” | Akceptowalne: komunikat wskazuje plik. Ewentualnie pomijać linie komentarzy |
| Domyślny `testTimeout` spada z 10 000 ms (obecny `vitest.config.ts`) do domyślnych 5 000 ms w projekcie `unit` | Low | Wolniejsze testy grafu z etapu 5 mogą przekraczać limit | Zostawić `testTimeout: 10_000` w konfiguracji głównej albo projektu `unit` |

## 🔍 Gaps

- **Important** — 1. Formy importu: Step 4 wymienia `import … from "x"`, `export … from "x"`, `import "x"` i `import("x")`, ale nie mówi o imporcie rozbitym na kilka linii, `import type … from "x"`, `export * from "x"` ani o pojedynczych cudzysłowach. Do Step 2 dopisać testy `listImports`:
  - `'import {\n  a,\n  b,\n} from "@nestjs/common";'` → `["@nestjs/common"]`;
  - `"import type { X } from 'langchain';"` → `["langchain"]`;
  - `'export * from "./a.js";'` → `["./a.js"]`;
  - `'const m = await import("pg");'` → `["pg"]`.
- **Important** — 2. Status: plan nie ma pola statusu. Dopisać na górze `docs/PLAN-IMPLEMENTACJI.md` linię `Status: Ready` albo status przy każdym etapie. Wtedy skille rozróżnią zadania gotowe i szkice.
- **Nice-to-have** — 3. `readSourceFiles`: nie mówi, które pliki czyta. Dopisać: tylko `*.ts`, rekurencyjnie, bez `node_modules`. Pliki `.gitkeep` pomija.
- **Nice-to-have** — 4. Kolejność wyników `findViolations`, gdy jeden import łamie dwie reguły (np. `@nestjs/common` w `src/domain/`). Dopisać: kolejność plików, potem kolejność reguł w `ARCHITECTURE_RULES`.

## 📋 Remediation plan

1. **Before implementation** — nic nie blokuje.
2. **During implementation (add to the plan)**:
   - testy form importu z luki 1;
   - `readSourceFiles` tylko dla `*.ts` (luka 3);
   - `testTimeout: 10_000` zachowany w `vitest.config.ts`.
3. **After implementation (follow-up)** — pole statusu w planie (luka 2) i kolejność wyników (luka 4).

## 🧪 Audit limits

- Przeszukane: `vitest.config.ts`, `package.json`, `tsconfig.json`, `.github/workflows/ci.yml`, drzewo `src/` i `tests/`, `node_modules/vitest` (wersja i typ `projects`), `docs/adr/0001-nestjs-opcja-prostsza.md`, Global Constraints i zadania 4.1 i 7.1 w planie.
- Nie uruchamiałem Vitest z nową konfiguracją. Plan podaje, że składnię `projects` sprawdzono na Vitest 5.1.1.
- `knowledge.sources` nie jest skonfigurowane. Brak `AGENTS.md`, więc nie było Task Routera. Zasady pochodzą z `CLAUDE.md`, `CODE_REVIEW.md` i planu.
- Brak `product-brief.md` i `.uxproof/`, bo zadanie nie dotyczy UI.
