#!/usr/bin/env bash
# Stop: sweep everything this turn changed before the agent finishes, one retry.
# Biome on changed files, the whole unit suite (about 2 s), then a whole-project typecheck.
export NO_COLOR=1 FORCE_COLOR=0
command -v jq >/dev/null || { echo "Hook end-of-turn.sh needs jq: install it or port the hook to Node." >&2; exit 2; }

INPUT=$(cat)

# Already sent back once by this hook: let it finish. The commit gate catches the rest.
# (loop_count covers Cursor, which imports this hook from .claude/settings.json.)
ACTIVE=$(printf '%s' "$INPUT" | jq -r '.stop_hook_active // false' 2>/dev/null)
LOOPS=$(printf '%s' "$INPUT" | jq -r '.loop_count // 0' 2>/dev/null)
if [ "$ACTIVE" = "true" ] || [ "${LOOPS:-0}" != "0" ]; then
  exit 0
fi

# Checkouts to sweep: the session's (payload cwd) plus every checkout the per-edit hook registered.
CWD=$(printf '%s' "$INPUT" | jq -r '.cwd // empty' 2>/dev/null)
SID=$(printf '%s' "$INPUT" | jq -r '.session_id // empty' 2>/dev/null | tr -cd 'A-Za-z0-9_-')
REGISTRY="${TMPDIR:-/tmp}/claude-hooks/${SID:-none}.roots"
ROOTS=()
while IFS= read -r r; do
  [ -n "$r" ] && [ -d "$r" ] && ROOTS+=("$r")
done <<LIST
$({ git -C "${CWD:-$PWD}" rev-parse --show-toplevel 2>/dev/null; [ -n "$SID" ] && cat "$REGISTRY" 2>/dev/null; } | sort -u)
LIST
if [ "${#ROOTS[@]}" -eq 0 ]; then
  jq -cn --arg m "end-of-turn.sh: no git checkout at ${CWD:-$PWD}, nothing checked." '{systemMessage: $m}'
  exit 0
fi

REPORT=""
for ROOT in "${ROOTS[@]}"; do
  cd "$ROOT" || continue

  # Changed and new files. Nothing changed (a Q&A turn): nothing to check here.
  CHANGED=$({ git diff --name-only HEAD; git ls-files -o --exclude-standard; } 2>/dev/null | sort -u)
  [ -n "$CHANGED" ] || continue

  # Changed files Biome covers. Also catches files rewritten through a shell command.
  FILES=()
  while IFS= read -r f; do
    case "$f" in
      *.ts|*.tsx|*.mts|*.cts|*.js|*.jsx|*.mjs|*.cjs|*.json|*.jsonc) [ -f "$f" ] && FILES+=("$f") ;;
    esac
  done <<LIST
$CHANGED
LIST

  if [ "${#FILES[@]}" -gt 0 ]; then
    OUT=$(npx --no-install biome check --no-errors-on-unmatched "${FILES[@]}" 2>&1 </dev/null) || REPORT="$REPORT
Biome errors in changed files ($ROOT):
$OUT
"
  fi

  # The unit suite runs in seconds: run all of it, so a red test in a module this turn
  # only imported is caught too. Integration tests need Docker: commit gate only.
  OUT=$(npx --no-install vitest run --project unit 2>&1 </dev/null) || REPORT="$REPORT
Unit tests fail ($ROOT):
$OUT
"

  OUT=$(npx --no-install tsc --noEmit --pretty false 2>&1 </dev/null) || REPORT="$REPORT
Typecheck fails ($ROOT):
$OUT
"
done

if [ -n "$REPORT" ]; then
  echo "Fix these before you finish:$REPORT" >&2
  exit 2
fi
# Green: start the next turn with an empty registry.
[ -n "$SID" ] && [ -f "$REGISTRY" ] && : >"$REGISTRY"
exit 0
