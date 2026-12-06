---
change_id: approval-ttl
title: Wygasanie czekającego zatwierdzenia zwrotu i poprawny outcome po błędzie biegu
status: archived
created: 2026-12-06
updated: 2026-12-06
archived_at: 2026-12-06T18:09:34Z
---

## Notes

Czekające zatwierdzenie zwrotu wygasa po APPROVAL_TTL_HOURS (domyślnie 168 h, T23 opcja 2): decyzja dla starszego przerwania wznawia bieg z odrzuceniem, zwraca 409 APPROVAL_EXPIRED i zapisuje approval.decided z outcome "expired". Audyt przy usuwaniu rozmów zostaje do zadania 11.17. Razem z tym poprawka uwagi z przeglądu ai-review na #22: gdy bieg po wznowieniu zakończy się błędem, ale zwrot o danym refundId jest zapisany, approval.decided dostaje outcome "applied", nie "failed".
