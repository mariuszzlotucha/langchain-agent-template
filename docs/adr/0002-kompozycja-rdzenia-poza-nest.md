# ADR 0002: Kompozycja rdzenia poza Nest

Data: 2026-12-03

Status: przyjęta

## Kontekst

ADR 0001 umieszcza Nest w `src/api/`, w tym samym pakiecie co rdzeń. Z rdzenia korzystają jednak także programy, które nie startują aplikacji Nest:

- Studio (`langgraphjs dev`) wczytuje grafy bezpośrednio, bez `NestFactory`.
- Skrypty w `scripts/` i ewaluacje w `evals/` uruchamia `tsx`. `tsx` nie emituje metadanych dekoratorów, więc DI Nest w nich nie działa (ustalenie 11 w `docs/plan-implementacji/ustalenia.md`).
- TS 7 nie ma klasycznego API kompilatora, więc nie używamy `@nestjs/cli`. Kod z `@nestjs/*` buduje tylko `tsc` (ustalenie 12).

Gdyby rdzeń składał kontener Nest, każdy z tych programów musiałby powtarzać składanie po swojemu.

## Decyzja

Rdzeń składa funkcja `createCore(env, overrides?)` w `src/composition.ts`, bez importów z `@nestjs/*`. Zwraca obiekt `Core` z konfiguracją, loggerem i metodą `close()`.

Nest opakowuje rdzeń jednym providerem `CORE` w `src/api/core.module.ts`. Kontrolery i serwisy wstrzykują `CORE` i biorą z niego to, czego potrzebują. Zamknięcie aplikacji Nest wywołuje `core.close()`.

Studio, skrypty i ewaluacje wywołują `createCore` bezpośrednio.

## Konsekwencje

- Jedno miejsce składania zależności dla Nest, Studio, skryptów i ewaluacji.
- Rdzeń nie zależy od Nest, więc przejście na opcję B z ADR 0001 (monorepo) to przeniesienie folderów: `src/composition.ts` i reszta rdzenia do `packages/agent-core`, `src/api/` do `apps/api`.
- Interfejs `Core` rośnie z kolejnymi zadaniami. Pierwsza wersja ma `env`, `logger` i `close()`. Zadanie 1.3 w `docs/plan-implementacji/etap-01-modele-obserwowalnosc-kompozycja.md` dopisuje `models` (`agent`, `utility`, `summary`, `fallback`) i `tracing`, a etap 4 persystencję (checkpointer, store, pula Postgresa i porty).
- `close()` jest idempotentne i zamyka zasoby w ustalonej kolejności: `tracing.flush()`, potem `store.stop()` i `pool.end()`. Każde zadanie, które dodaje zasób, dopisuje jego zamknięcie.
- `CoreOverrides` pozwala podmienić części rdzenia (na razie logger) bez zmiany `createCore`.
