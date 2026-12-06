---
change_id: agent-guardrails
title: Odporność agenta na awarie modelu, ochrona PII i limit żądań
status: archived
created: 2026-12-06
updated: 2026-12-06
archived_at: 2026-12-06T20:34:37Z
---

## Notes

Pracownik dostaje odpowiedź mimo chwilowej awarii modelu (ponowienia, opcjonalnie model zapasowy), dane osobowe nie trafiają do modelu, a zbyt częste żądania dostają odmowę 429. Zakres: middleware PII, ponawiania i modelu zapasowego (zadanie 5.3), limit żądań (zadanie 10.4), model zagrożeń w docs/THREAT-MODEL.md. Test sprawdza kolejność middleware (od niej zależy, czy fallback się uruchamia); sprawdzenie ręczne obejmuje zły klucz modelu.
