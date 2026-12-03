# Review fixes: nest-app-skeleton

Źródło: `reviews/impl-review.md` (2026-12-03).

## F5: pino-http loguje wszystkie nagłówki i pełny URL

- **Kiedy:** razem z S-03 (nagłówki `x-user-id`, `x-tenant-id`) albo S-09 (uwierzytelnianie), co nastąpi pierwsze.
- **Problem:** `src/observability/logger.ts` maskuje tylko `authorization` i `cookie`. W próbie z 2026-12-03 nagłówek `x-api-key` trafił do logu jawnie. Surowy identyfikator użytkownika w logu łamie zasadę „tylko `userIdHash`” (`docs/PLAN-IMPLEMENTACJI.md:1681`).
- **Do zrobienia:** w `pinoHttp` (`src/api/app.module.ts`) dodać `serializers.req` z listą dozwolonych pól (`id`, `method`, ścieżka bez query string) albo dopisać `req.headers["x-api-key"]`, `req.headers["x-user-id"]`, `req.headers["x-tenant-id"]` do `redact.paths` w `createLogger`. Sprawdzić też query string pod kątem PII.
