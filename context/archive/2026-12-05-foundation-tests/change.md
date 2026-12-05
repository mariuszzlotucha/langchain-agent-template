---
change_id: foundation-tests
title: Testy automatyczne dla F-01 i F-02 (API Nest, modele, env, architektura)
status: archived
created: 2026-12-05
updated: 2026-12-05
archived_at: 2026-12-05T00:11:51Z
---

## Notes

Testy automatyczne dla F-01 i F-02 (roadmap S-00, PLAN-ALTERNATYWNY etap 2b): API Nest (/v1/health, /v1/ready, 404 z requestId równym x-request-id, przekazany x-request-id, 413 PAYLOAD_TOO_LARGE, 400 VALIDATION_FAILED, AppExceptionFilter, ZodValidationPipe) przez configureApp na losowym porcie i fetch, bez nowych pakietów; modele (parseModelSpec, createChatModel i createEmbeddings dla openai/anthropic/openrouter bez sieci, przekazanie timeoutMs i maxRetries); loadEnv wymaga klucza tylko dla użytych dostawców; redakcja zamaskowanego klucza w model:check; reguła architektury dla pakietów dostawców z przypadkiem łamiącym. Najpierw /10x-test-plan i /10x-configure-hook. Kodu produkcyjnego nie zmieniamy, poza wydzieleniem funkcji redakcji, jeśli test jej potrzebuje. Bramka: npm run typecheck && npm run lint && npm test, a celowe zepsucie daje czerwony test.
