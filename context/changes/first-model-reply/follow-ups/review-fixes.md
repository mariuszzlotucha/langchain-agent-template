# Review follow-ups: first-model-reply

Źródło: `reviews/impl-review.md` (2026-12-05).

- **F5 (część odłożona):** cena zapisu do cache. `@langchain/anthropic` wlicza `cache_creation_input_tokens` do `input_tokens`, a Anthropic bierze za nie 1,25× albo 2× ceny wejścia. Gdy projekt włączy prompt caching, dodać `cacheWriteUsdPerMTok` do `ModelPrice` i odczyt `input_token_details.cache_creation` w `createUsageRecorder`.
