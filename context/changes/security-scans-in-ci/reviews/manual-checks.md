# Sprawdzenia ręczne: security-scans-in-ci

## 4.2 PR implementacji (#61), commit 9fbe0d9 — PASS

Przebieg workflow Security  (2026-12-09):

- `secret-scan`: zielony. Autotest: "The scanner reported the planted key, the planted URL password and the key added in the merge commit." Skan: "No secrets in the scanned commits."
- `sast`: zielony. Podsumowanie bramki: "Findings: 1. Blocking: 0. Excepted: 1. Exceptions without a finding: 0." Jedyny wyjątek to `js/insufficient-password-hash` w `src/api/common/auth/safe-compare.ts` z powodem z `.github/codeql/allowlist.json`.
- Wpis wyjątku ma `sources` = `["src/api/common/auth/api-key-identity.guard.ts"]`, a wynik z prawdziwego SARIF CodeQL 2.27.6 w CI do niego pasuje (inaczej byłoby "Exceptions without a finding: 1").

## 4.1, 4.3, 4.4 — oczekują

- 4.1: próbny PR ze sztucznym sekretem i podatnym kodem; czeka na zgodę właściciela.
- 4.3 i 4.4: po merge'u i potwierdzeniu właściciela.
