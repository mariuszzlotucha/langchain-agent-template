<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Szkielet NestJS (F-01, etap 1 planu alternatywnego)

- **Plan**: `context/changes/nest-app-skeleton/plan.md`
- **Mode**: Deep
- **Date**: 2026-12-03
- **Verdict**: REVISE (po poprawkach: SOUND)
- **Findings**: 0 critical, 2 warnings, 2 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | WARNING |
| Lean Execution | PASS |
| Architectural Fitness | PASS |
| Blind Spots | WARNING |
| Plan Completeness | PASS |

## Grounding

Ścieżki: 8/8 ✓. Symbole: 5/5 ✓ (`loadEnv` jest w `env.ts:124`, plan podawał `:121`). Brief↔plan: ✓.

Próba: Nest 12.6.0, TS 7.0.2 i nestjs-pino 5.3.2 w aplikacji próbnej, sprawdzonych 6 twierdzeń:
- `npm audit --omit=dev --audit-level=high`: 0 podatności.
- Opcjonalne peer dependencies nie są instalowane.
- Limit 64 KB działa.
- TS 7 emituje `design:paramtypes`.
- `ConfigError` przechodzi przez `NestFactory.create` jako ta sama instancja.

## Findings

### F1 — requestId missing on 413 and 400 from the body parser

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: End-State Alignment
- **Location**: Phase 2 §2–4; Desired End State; brief Success Criteria
- **Detail**: `useBodyParser` calls `app.use()` at once (`express-adapter.js:367-371`). nestjs-pino mounts its middleware in `init()` (`nest-application.js:118-156`), so the parser runs first. In the probe, 413 and 400 had `reqId: null`, no `x-request-id` header and no pino-http log line.
- **Fix A ⭐ Recommended**: `resolveRequestId(req, res)` in `src/api/common/request-id.ts`, used as `genReqId` and as the filter's fallback.
  - Strength: one small file; body and header always agree.
  - Tradeoff: no pino-http access log for 413/400.
  - Confidence: HIGH — the probe shows the filter runs and can set headers.
  - Blind spot: none significant.
- **Fix B**: `bodyParser: false` and mount the JSON parser after pino-http.
  - Strength: full access log.
  - Tradeoff: parser order not tested.
  - Confidence: MED.
  - Blind spot: interaction with `isMiddlewareApplied`.
- **Decision**: FIXED (Fix A)

### F2 — Filter reads exception.type, but Nest wraps parser errors

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Critical Implementation Details "Błędy body-parsera"; Phase 2 §4
- **Detail**: `ExpressAdapter.mapException` (`express-adapter.js:501-529`) turns parser errors into `HttpException(413)` and `BadRequestException`. `type` survives only in `cause.type`, so the planned rule never fired and the Express fallback was not needed. The 400 message holds parser text.
- **Fix**: Map by `HttpException` status with fixed messages per code; never copy `exception.message` into the body.
- **Decision**: FIXED

### F3 — Bad config also prints Nest's own stack trace

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Critical Implementation Details "Błąd konfiguracji"; Progress 2.12
- **Detail**: Before rethrowing `ConfigError`, Nest flushes its log buffer and prints the error and stack through `ConsoleLogger` (`[ExceptionHandler]`). The text holds names and reasons only.
- **Fix**: Mark the extra print as expected in criterion 2.12.
- **Decision**: FIXED

### F4 — Progress titles and leftover hedges

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Progress 2.7–2.12; Phase 2 §2; Current State
- **Detail**: Progress rows were shorter than the criteria. The `imports: [CoreModule]` hedge was unnecessary (the probe confirmed it). The line number for `loadEnv` was wrong.
- **Fix**: Copy the full criteria into Progress, remove the hedge, correct the line number.
- **Decision**: FIXED
