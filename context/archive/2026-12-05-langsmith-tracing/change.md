---
change_id: langsmith-tracing
title: Śledzenie biegów agenta w LangSmith z requestId, ochroną danych i kosztem
status: archived
created: 2026-12-05
updated: 2026-12-05
archived_at: 2026-12-05T16:01:29Z
---

## Notes

Jak podpiąć LangSmith do biegów agenta (createAgent w askSupportAgent i replyOnce-podobnych wywołań), żeby każdy bieg miał requestId w metadanych i łączył się z logiem żądania, dane wrażliwe nie trafiały do trace'ów (anonymizer, hideInputs, hideOutputs, userIdHash zamiast userId), a callbacki biegu rejestrowały koszt każdego wywołania modelu także w biegach przerwanych limitem albo czasem oraz oryginalne błędy narzędzi ukryte przez ToolErrorSanitizer? Co z tego daje langsmith i @langchain/core w przypiętych wersjach, a co trzeba napisać samemu?
