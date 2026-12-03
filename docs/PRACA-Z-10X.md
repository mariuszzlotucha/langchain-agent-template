# Praca ze skillami 10x

Każda zmiana w repozytorium przechodzi przez skille `10x-*` z `~/.claude/skills`. Ślad pracy leży w `context/`:

- `context/changes/<change-id>/`: zmiana w toku (`change.md`, `research.md`, `plan.md`, przeglądy);
- `context/archive/<change-id>/`: zmiana skończona, tylko do odczytu;
- `context/foundation/`: dokumenty żyjące dłużej niż jedna zmiana.

Specyfikacją projektu pozostaje `docs/PLAN-IMPLEMENTACJI.md`. Plan zmiany w `context/changes/<id>/plan.md` rozpisuje jedno zadanie z tego pliku na fazy.

## Jedna zmiana, krok po kroku

| Krok | Polecenie | Co powstaje |
|---|---|---|
| 1. Start | `/10x-new <change-id> <intencja>` | `context/changes/<id>/change.md` |
| 2. Badanie (opcjonalnie) | `/10x-research <id>` | `research.md` z odnośnikami do kodu i planu |
| 3. Plan | `/10x-plan <id>` | `plan.md` z fazami, kryteriami i poleceniami weryfikacji |
| 4. Przegląd planu | `/10x-plan-review <id>` | uwagi do planu przed kodem |
| 5. Implementacja | `/10x-implement <id>` (bez nadzoru: `/10x-goal-implement <id>`) | kod faza po fazie, odhaczone wiersze w `plan.md` |
| 6. Przegląd kodu | `/10x-impl-review <id>` | scorecard; lista kontrolna repozytorium w `CODE_REVIEW.md` |
| 7. Bramka | `npm run typecheck && npm run lint && npm test` | to samo co w `.github/workflows/ci.yml` |
| 8. Commit i PR | Conventional Commits, PR do `main` | |
| 9. Archiwum | `/10x-archive <id>` | folder przeniesiony do `context/archive/` |

Identyfikator zmiany dla zadania z planu: `zadanie-<etap>-<numer>-<slug>`, np. `zadanie-0-2-env-config`.

## Skille pomocnicze

- `/10x-status`: gdzie jesteś i co dalej;
- `/10x-tdd`: test przed kodem przy zadaniach z krokiem „najpierw FAIL”;
- `/10x-health-check`, `/10x-repo-map`: stan repozytorium i mapa kodu;
- `/10x-agents-md` i `/10x-rule-review AGENTS.md`: zadanie 11.22 (`AGENTS.md`);
- `/10x-lesson`: wniosek z przeglądu, który ma wpływać na kolejne zmiany.
