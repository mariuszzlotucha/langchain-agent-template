---
change_id: expired-approval-reply
title: Prawdziwa odpowiedź modelu po wygaśnięciu zatwierdzenia zwrotu
status: archived
created: 2026-12-06
updated: 2026-12-06
archived_at: 2026-12-06T18:51:32Z
---

## Notes

Po wygaśnięciu zatwierdzenia zwrotu model odpisuje pracownikowi zgodnie z prawdą: zatwierdzenie wygasło, zwrotu nie wykonano, sprawa wymaga ręcznej weryfikacji — bez sformułowań sugerujących, że prośba czeka albo została wysłana. Zmiana EXPIRED_REJECT_MESSAGE (albo promptu agenta) plus eval, który to pilnuje. Kontekst: test ręczny 1.4 z approval-ttl (context/archive/2026-12-06-approval-ttl/reviews/manual-checks.md) — gpt-4.1-mini odpisał „Wysłałem prośbę o zwrot 250 zł … musi go zatwierdzić pracownik”.
