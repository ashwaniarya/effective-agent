#!/usr/bin/env bash
# One benchmark run: fresh fixture repo -> headless claude -> hidden tests -> grade.
# Costs API credits per real run; use --dry-run to see the commands first.
set -euo pipefail

BENCH="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODEL=sonnet
TIMEOUT_SECONDS=900

usage() { echo "usage: bench/run.sh <off|lite|full|ultra> <n> [--dry-run]" >&2; exit 2; }
COND="${1:-}"; N="${2:-}"; DRY=0
[[ "${3:-}" == "--dry-run" ]] && DRY=1
case "$COND" in off|lite|full|ultra) ;; *) usage ;; esac
[[ "$N" =~ ^[0-9]+$ ]] || usage

OUT="$BENCH/out/$COND-$N"
PROMPT="$BENCH/prompt.md"

run() { if (( DRY )); then printf '%s\n' "$1"; else eval "$1"; fi; }

if (( ! DRY )); then
  for required in prompt.md fixture grade.js hidden expected-tree.json; do
    [[ -e "$BENCH/$required" ]] || { echo "missing $BENCH/$required (hidden/ is not shipped in this repo; add your own tests to run the benchmark)" >&2; exit 1; }
  done
fi

# "off": the hook writes the default level on every startup and refuses "off" as a
# default, so the only no-edit way to silence it is an unwritable state dir.
# shortcut: relies on the hook's catch-all error path, upgrade if the hook learns MAYA_DEFAULT_MODE=off
if [[ "$COND" == off ]]; then
  MAYA_ENV="MAYA_STATE_DIR=/dev/null"
else
  MAYA_ENV="MAYA_STATE_DIR=$OUT/state MAYA_DEFAULT_MODE=$COND"
fi

run "rm -rf '$OUT' && mkdir -p '$OUT'"
run "cp -R '$BENCH/fixture' '$OUT/proj'"
run "git -C '$OUT/proj' init -q && git -C '$OUT/proj' add -A && git -C '$OUT/proj' commit -q -m fixture"
run "printf '{\"condition\":\"%s\",\"n\":%s,\"date\":\"%s\",\"model\":\"%s\",\"prompt_sha256\":\"%s\",\"claude\":\"%s\"}\n' \
  '$COND' '$N' \"\$(date -u +%FT%TZ)\" '$MODEL' \"\$(shasum -a 256 '$PROMPT' | cut -c1-64)\" \"\$(claude --version | cut -d' ' -f1)\" > '$OUT/meta.json'"
run "cd '$OUT/proj' && env $MAYA_ENV perl -e 'alarm $TIMEOUT_SECONDS; exec @ARGV' \
  claude -p \"\$(cat '$PROMPT')\" --output-format stream-json --verbose --include-hook-events \
  --model $MODEL --permission-mode acceptEdits \
  --allowedTools 'Agent,Read,Edit,Write,Glob,Grep,Bash(node *),Bash(npm *),Bash(git *)' \
  --max-turns 80 > '$OUT/run.jsonl' 2> '$OUT/run.err' || echo \"claude exited \$?\" >> '$OUT/run.err'"
run "FIXTURE_DIR='$OUT/proj' node --test --test-reporter=tap '$BENCH/hidden/' > '$OUT/hidden.txt' 2>&1 || true"
run "node '$BENCH/grade.js' '$OUT/run.jsonl' --expected '$BENCH/expected-tree.json' --hidden '$OUT/hidden.txt' --json > '$OUT/score.json'"
run "node '$BENCH/grade.js' '$OUT/run.jsonl' --expected '$BENCH/expected-tree.json' --hidden '$OUT/hidden.txt'"
