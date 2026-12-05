---
change_id: api-auth
title: Klucz API na endpointach rozmowy i tożsamość z guarda zamiast DEMO_USER_ID_HASH
status: archived
created: 2026-12-05
updated: 2026-12-05
archived_at: 2026-12-05T16:39:16Z
---

## Notes

Żądanie do endpointów rozmowy bez klucza API dostaje 401, a tożsamość z guarda (userIdHash z hmacId) zastępuje DEMO_USER_ID_HASH w kontekście narzędzi i metadanych biegu (zadanie 7.2)
