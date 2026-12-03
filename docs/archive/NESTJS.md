# Szablon w aplikacji z backendem NestJS

Data: 2026-11-20

Pytanie: czy użycie tego szablonu w aplikacji z backendem NestJS wymaga dużych zmian?

Odpowiedź: nie. Struktura oddziela framework od logiki, więc NestJS dotyka tylko trzech miejsc: `src/http/`, `src/container.ts` i `src/config/`.

Bez zmian zostają: `agents/`, `graphs/`, `workflows/`, `domain/`, `ports/`, `adapters/`, `tools/`, `middleware/`, `memory/`, `retrieval/`, `ingestion/`, `observability/` i `evals/`.

---

## 1. Co się zmienia

| Szablon | W NestJS |
|---|---|
| `src/container.ts` | Moduły Nest z providerami `useFactory`, które wywołują te same fabryki `createX(deps)` |
| `src/http/routes/*.route.ts` | Kontrolery. Streaming przez `@Sse()` z `Observable` albo przez `@Res()` i ręczne SSE |
| `src/http/middleware/` | Auth jako `Guard`, `Idempotency-Key` jako `Interceptor`, error handler jako `ExceptionFilter` |
| `src/http/schemas.ts` | `ZodValidationPipe` (np. z `nestjs-zod`), schematy Zod zostają |
| `src/config/env.ts` | `ConfigModule.forRoot({ validate: (raw) => envSchema.parse(raw) })` |
| Shutdown w `src/index.ts` | `app.enableShutdownHooks()`, a pulę `PostgresSaver` zamykasz w `onModuleDestroy` |
| `src/observability/logger.ts` (pino) | `nestjs-pino` |
| `AbortController` przy SSE | `req.on("close", () => controller.abort())` w kontrolerze |

Zasada: Nest jest cienką warstwą. Kontroler przyjmuje request, wywołuje agenta lub graf z providera i streamuje wynik. Nie dodawaj dekoratorów Nest w `agents/` ani `graphs/`. Wtedy rdzeń da się testować bez Nesta.

---

## 2. Pułapki w obecnej konfiguracji szablonu

1. **Reguła `useImportType` w Biome psuje DI.** Biome zamienia `import { TicketService }` na `import type`. Wtedy `emitDecoratorMetadata` nie ma klasy w runtime i Nest nie wstrzyknie zależności. Wyłącz tę regułę dla plików Nest albo używaj wszędzie `@Inject(TOKEN)`.
2. **`verbatimModuleSyntax` powoduje ten sam problem.** Wyłącz go w projekcie z Nest.
3. **Dekoratory.** Dodaj do `tsconfig.json`: `experimentalDecorators: true` i `emitDecoratorMetadata: true`.
4. **`tsx` i Vitest (esbuild) nie emitują metadanych dekoratorów.** Do uruchamiania w dev użyj `nest start --watch` albo SWC. Do Vitest dodaj `unplugin-swc`. Bez tego DI oparte na typach w konstruktorze nie działa.
5. **TypeScript 7.0.2.** Nie sprawdziłem, czy natywny kompilator obsługuje `emitDecoratorMetadata`. Zweryfikuj to przed startem. Bezpieczny wybór dla Nest to TypeScript 5.x.
6. **ESM.** Szablon ma `"type": "module"`. Nest 11 działa w ESM, ale `nest new` domyślnie generuje CommonJS. Zostań przy ESM i `NodeNext`. LangChain v1 i LangGraph działają w obu trybach.

---

## 3. Opcje podłączenia

- **Opcja A, prostsza:** zamieniasz `src/http/` na `src/api/` z modułami Nest, a `src/container.ts` na `src/api/agent.module.ts`. Reszta `src/` zostaje.
- **Opcja B, monorepo:** rdzeń (`src/` bez `http`) staje się pakietem, np. `packages/agent-core`. Aplikacja Nest (`apps/api`) importuje go jak bibliotekę. Ten sam rdzeń można podpiąć pod Fastify, Nest albo workera.

---

## 4. Decyzja

**Wybrana opcja: A, prostsza.** Zapis decyzji: `docs/adr/0001-nestjs-opcja-prostsza.md`.

Docelowy układ:

```
src/
  api/                     # zamiast http/ i container.ts
    main.ts                # NestFactory, enableShutdownHooks
    app.module.ts          # ConfigModule + moduły funkcjonalne
    agent.module.ts        # providery useFactory → createX(deps)
    chat/
      chat.controller.ts   # @Sse() + AbortController
      resume.controller.ts # Command({ resume }) + Guard
    common/
      guards/              # auth
      interceptors/        # Idempotency-Key
      filters/             # ExceptionFilter → AppError
      pipes/               # ZodValidationPipe
  agents/ graphs/ workflows/ domain/ ports/ adapters/ tools/
  middleware/ memory/ retrieval/ ingestion/ observability/ config/ errors/
```

Zmiany w konfiguracji przy wdrożeniu opcji A (punkty z sekcji 2):

- `tsconfig.json`: `experimentalDecorators`, `emitDecoratorMetadata`, bez `verbatimModuleSyntax`.
- `biome.json`: `useImportType` wyłączone co najmniej dla `src/api/`.
- `vitest.config.ts`: `unplugin-swc`.
- `package.json`: `@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express` lub `@nestjs/platform-fastify`, `@nestjs/config`, `nestjs-pino`, `@nestjs/cli` i `@swc/core` w dev.
- TypeScript: najpierw sprawdzić `emitDecoratorMetadata` w 7.0.2, w razie problemu przejść na 5.x.

---

## 5. Korekty po weryfikacji (2026-11-20)

Dopisane 2026-12-03 przy przeniesieniu do archiwum (krok 6 zadania 7.1 w planie). Wcześniejsze sekcje zostają bez zmian.

1. Pkt 2 jest nieaktualny: `verbatimModuleSyntax` nie psuje DI. Problemem jest tylko `import type` klasy, który wymusza reguła Biome `useImportType`.
2. Pkt 4: Vitest 5 emituje metadane według `tsconfig`, więc SWC jest zbędne. `tsx` metadanych nie emituje.
3. Pkt 5: TS 7.0.2 obsługuje `emitDecoratorMetadata`. Natomiast `@nestjs/cli` nie zadziała, bo TS 7 nie ma API kompilatora.
4. Pkt 6: NestJS 12.6.0 jest natywnie ESM.
5. Tabela w sekcji 1: rozłączenie klienta wykrywa `res.on("close")`, a nie `req.on("close")`.
6. Biome wymaga `unsafeParameterDecoratorsEnabled`.
7. Pakiety: bez `@nestjs/config`, `@nestjs/cli` i `@swc/core`.

Obowiązujący stan: `docs/PLAN-IMPLEMENTACJI.md`, sekcja „Ustalenia z weryfikacji” (ustalenia 9–13) i zadanie 7.1.
