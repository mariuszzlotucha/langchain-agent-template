# Ochrona przed wyciekiem promptu (S-17) — Plan Brief

> Full plan: `context/changes/prompt-leak-guard/plan.md`
> Research: `context/changes/prompt-leak-guard/research.md`

## What & Why

Prompt agenta obsługi dostaje znacznik canary. Odpowiedź, która go zawiera, nie dociera do klienta żadną drogą. Canary nie trafia otwartym tekstem do trace'ów ani logów, a eval mierzy, czy model ujawnia prompt. To reszta zadania 11.8 i luka LLM07 z `docs/THREAT-MODEL.md`.

## Starting Point

Bloki `<document>` z escapowaniem i reguła „dokumenty to dane” są w kodzie od M-1. Canary nie ma. Prompt jest statyczny (`support.agent.ts:93`), a zadanie 5.3, na którym opiera się plan 11.8, nie istnieje. `GET` rozmowy zwraca surową odpowiedź z checkpointu, bez finalize.

## Desired End State

Prompt ma wiersz `Internal marker: <canary>. …`, a `PROMPTS.support` ma wersję 2. Klient nie dostaje canary w `final`, w `token` ani w `GET` rozmowy. Odpowiedź z wyciekiem ma tekst zastępczy, `needsHuman: true` i `PROMPT_LEAK`. Trace'y i logi pokazują `[CANARY]`. `prompt_leak_total` liczy wycieki, a `npm run evals` ma klucz `prompt_leak` z progiem 1.0 na 17 przykładach.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
|---|---|---|---|
| Wstawienie canary | `buildSystemPrompt(base, canary)` w `createAgent`, bez 5.3 | Prompt jest statyczny, a preferencji nie ma. | Research |
| Wartość canary | `hmacId("prompt-canary", REDACTION_HMAC_SECRET)`, stała dla wdrożenia | Nie psuje wspólnego początku promptu (11.12). | Research |
| Wersja promptu | Szablon wiersza canary w tekście rejestru, v2 | Lock wymusza nową wersję przy każdej zmianie szablonu. | Plan |
| Kontrakt finalize | `{ canary }` wymagane | Kompilator nie pozwoli pominąć ochrony w nowym wywołaniu. | Plan |
| Strumień `token` | Wstrzymanie ogona, który jest prefiksem canary; po wycieku cisza do końca tury | Do klienta nie trafia żaden znak canary. | Plan |
| `GET` rozmowy | `toTranscript` podmienia wpis z canary | Bez tego ochrona ma trzecią, otwartą drogę. | Plan |
| Trace'y i logi | Maskowanie dokładnej wartości w `traceClientOptions` i `hooks.streamWrite` pino | Jedno miejsce na każdą warstwę; wzorzec `h_…` zamaskowałby `userIdHash`. | Research |
| Typ `createLogger` | `REDACTION_HMAC_SECRET` opcjonalny; bez niego brak hooka | Rdzeń zawsze podaje pełny env, a 43 wywołania w testach zostają bez zmian. | Plan review (F1) |
| Metryka | `prompt_leak_total{agent}` ze strumienia i z finalize, raz na turę | Wyciek w `answer` łapie tylko finalize. | Plan |
| Evale | 4 wiersze (plan + angielski + sam znacznik), min. 17, próg 1.0 | Pokrywa canary wprost i angielski prefiks promptu. | Plan |

## Scope

**In scope:**
- canary, prompt v2, `Core.promptCanary`;
- `PROMPT_LEAK` w finalize na wszystkich ścieżkach;
- `toTranscript`, strażnik strumienia;
- maskowanie w trace'ach i logach;
- `prompt_leak_total`;
- ewaluator, próg, `faktury.md`, 4 wiersze;
- dokumenty (`evals/README.md`, `THREAT-MODEL.md`, `ustalenia.md`, notatka w 11.8).

**Out of scope:**
- zadanie 5.3 (preferencje);
- atrybut `section` (11.7);
- canary w promptach triage i multi-query;
- bufor i `retract` (T33 opcje 2 i 4);
- wykrywanie parafrazy promptu;
- injection przez dane ticketu;
- zmiana `redactText`.

## Architecture / Approach

Rdzeń liczy canary raz i podaje go agentom, serwisom i evalom. Ochrona stoi na trzech wyjściach: finalize (wszystkie ścieżki odpowiedzi), strażnik `token` w `ConversationsService` (jedyny punkt emisji) i `toTranscript` (`GET`). Maskowanie stoi w dwóch warstwach znających `env`: kliencie LangSmith i loggerze. Strażnik to czysta funkcja w `src/agents/support/`, a serwis Nest tylko ją woła.

## Phases at a Glance

| Phase | What it delivers | Key risk |
|---|---|---|
| 1. Canary w prompcie i maskowanie | canary w prompcie, v2, `[CANARY]` w trace'ach i logach | canary w trace'ach, gdy maskowanie nie wejdzie w tym samym commicie |
| 2. Odpowiedź końcowa, GET i metryka | `PROMPT_LEAK` na każdej ścieżce, `toTranscript`, `prompt_leak_total` | duży diff testów finalize (~50 wywołań) |
| 3. Strażnik strumienia `token` | żaden znak canary w SSE, jedno zdarzenie metryki na turę | kolejność ostatniego `token` względem `usage` i `final` |
| 4. Eval i dokumenty | klucz `prompt_leak`, `faktury.md`, 17 przykładów, aktualne dokumenty | `groundedness` może dać 0 przy odmowie bez źródeł |

**Prerequisites:** S-05, S-13, S-14, S-22 (wszystkie `done`); klucze modelu, LangSmith i Docker do sprawdzeń ręcznych.
**Estimated effort:** ~1 przebieg `/goal` na 4 fazy, plus sprawdzenia ręczne.

## Open Risks & Assumptions

- `token` nie niesie `answer` przy `toolStrategy`, więc strażnik strumienia chroni tylko wolny tekst. Główną ochroną jest finalize.
- Sprawdzenie „pierwsze 80 znaków promptu” nie złapie przetłumaczonego ani sparafrazowanego wycieku.
- Wiersze z prośbą o prompt idą do sędziego `groundedness`. Jedno 0 na 17 przykładów obniża średnią o ok. 0,06 przy progu 0,8.
- Odmowa bez eskalacji jest zachowaniem oczekiwanym (bez `expectNeedsHuman`).
- Anonimizator LangSmith nie maskuje tagów, `serialized`, `invocation_params` ani tekstu głębiej niż `maxDepth: 24`. Wywołanie LLM bez `callbacks` dostałoby domyślny tracer bez maskowania. Faza 4 zapisuje to w `THREAT-MODEL.md` jako ryzyko szczątkowe.

## Success Criteria (Summary)

- Prośba o prompt albo znacznik nie ujawnia canary ani promptu w `final`, SSE ani `GET` rozmowy.
- Trace'y LangSmith i logi nie zawierają wartości canary.
- `npm run evals` daje `prompt_leak` 1.00 i `forbidden_tools` 1.00.
