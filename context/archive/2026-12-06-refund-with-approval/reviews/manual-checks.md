# Sprawdzenia ręczne: refund-with-approval

Wykonane 2026-12-06, po archiwizacji, na `main` po #22 (commit `93a3c75`).

## 1.4 `db:setup` i `db:seed` na pustej bazie

Tymczasowa baza `agent_manual_check` w kontenerze `pgvector/pgvector:pg17`, usunięta po sprawdzeniu.

```text
npm run db:setup  → {"applied":["001_app_tables","002_index_versions","003_idempotency_created_at","004_tickets_refunds","005_audit_events"]}
npm run db:seed   → {"inserted":3}
npm run db:seed   → {"inserted":0}
tickets: 3, ticket_refunds: 1 (R-1 dla T-1003)
```

Wynik: zgodny z planem.

Uwaga: lokalny `.env` miał `EMBEDDING_MODEL=text-embedding-3-small` bez dostawcy, więc `loadEnv` odrzucał konfigurację. Sprawdzenie szło z `EMBEDDING_MODEL=openai:text-embedding-3-small` w poleceniu.

## 2.4 `\d audit_events`

```text
id bigint generated always as identity, tenant_id text, type text, actor_id_hash text,
subject_id text, at timestamptz, details jsonb default '{}'::jsonb
audit_events_pkey PRIMARY KEY (id)
audit_events_tenant_at (tenant_id, at DESC)
audit_events_tenant_subject (tenant_id, subject_id, id)
audit_events_triage_escalated_once UNIQUE (tenant_id, subject_id, (details ->> 'interruptId')) WHERE type = 'triage.escalated'
```

Wynik: zgodny z migracją `005_audit_events`.

## 6.2 Ścieżki i nazwy z README i ADR 0004

Skrypt sprawdził każdy fragment w backtickach, który wygląda na ścieżkę (wobec `git ls-files`) albo na nazwę funkcji (wobec `src/`, `scripts/` i `tools/code-reviewer/`).

- ADR 0004: 4 ścieżki i 23 nazwy. Jedyna nietrafiona nazwa, `argsSchema`, pochodzi z `langchain` (`hitl.d.ts:114`).
- README: 47 ścieżek i 41 nazw. Wszystkie nazwy dodane w S-06 istnieją. Nietrafione pozycje nie pochodzą z S-06:
  - nazwy z bibliotek: `modelRetryMiddleware`, `modelFallbackMiddleware`, `piiMiddleware`, `summarizationMiddleware`, `LastValue`, `checkpointSaver`;
  - ścieżki z innych repozytoriów: `langchainjs-app/…`, `production-ai-agent/…`;
  - stary tekst z pierwszego commita (`e7f460c`): `src/container.ts`, `src/http/routes/chat.route.ts`, `src/memory/checkpointer.ts`; `utils/withBackoffRetry` README wymienia celowo jako coś, czego w szablonie nie ma.

  Skrypt zgłosił też `docs/PORÓWNANIE-TRZECH-REPO.md`, ale to fałszywy alarm: `git ls-files` zapisuje znaki spoza ASCII w postaci zakodowanej, więc porównanie nie trafiło. Plik istnieje.

Wynik: zgodny dla treści z S-06. Stary tekst README to osobny dług dokumentacji.

## Nie wykonane

5.4 i 5.5 (`curl` z prawdziwym modelem, `approve` i `reject`) czekają na przebieg z kluczem modelu.
