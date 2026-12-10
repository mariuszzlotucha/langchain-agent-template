---
change_id: prompt-leak-guard
title: Ochrona przed wyciekiem promptu (zadanie 11.8): canary, bloki document i eval
status: archived
created: 2026-12-10
updated: 2026-12-10
archived_at: 2026-12-10T21:28:50Z
---

## Notes

Co z zadania 11.8 (bloki <document>, canary w prompcie, zatrzymanie odpowiedzi i strumienia z canary, metryka prompt_leak_total, PROMPTS.support v2, eval prompt-leak) już jest w kodzie, a czego brakuje? Jak dodać canary tak, żeby nie trafił do trace'ów i logów bez redakcji, i jak zatrzymać strumień token przed klientem zgodnie z T33 (opcja 1)? Które przypadki evali i progi trzeba dopisać?
