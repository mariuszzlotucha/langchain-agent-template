# ADR 0001: NestJS jako warstwa HTTP w jednym pakiecie

Data: 2026-11-20

Status: przyjęta

## Kontekst

Szablon będzie używany w aplikacjach z backendem NestJS. Rozważone opcje są opisane w `docs/archive/NESTJS.md`, sekcja 3:

- A: Nest w `src/api/` w tym samym pakiecie co rdzeń.
- B: monorepo z rdzeniem w `packages/agent-core` i aplikacją Nest w `apps/api`.

## Decyzja

Wybieram opcję A, prostszą.

`src/http/` i `src/container.ts` zostaną zastąpione przez `src/api/` z modułami Nest. Pozostałe foldery `src/` się nie zmieniają.

## Konsekwencje

- Jeden `package.json`, jeden build, prostszy start.
- Rdzeń nie jest osobnym pakietem, więc inne aplikacje nie mogą go importować jako biblioteki. Przejście na opcję B będzie wymagało przeniesienia folderów.
- Rdzeń (`agents/`, `graphs/`, `domain/` itd.) nadal nie może importować niczego z `@nestjs/*`. To utrzymuje możliwość przejścia na opcję B.
- Trzeba zmienić konfigurację TypeScript, Biome i Vitest pod dekoratory. Obowiązująca lista jest w `docs/plan-implementacji/`: zadanie 7.1 („Zmiany w narzędziach”, `etap-07-api-nestjs.md`) i ustalenia 9–12 (`ustalenia.md`). Pierwotna lista w `docs/archive/NESTJS.md`, sekcja 4, ma błędy poprawione w sekcji 5 tego dokumentu.
- Opcja B (monorepo) jest w `docs/REJECTED.md` z warunkiem powrotu.
