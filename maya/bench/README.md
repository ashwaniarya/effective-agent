# Maya bench

The hidden grading suite (`bench/hidden/`) is not shipped in this copy, so `run.sh` stops with a "missing" message before spending any API credits. Supply your own `bench/hidden/` tests to run the full benchmark; `grade.js` and its unit tests work without it.

Does Maya mode (delegation through leads and workers) change what a headless
`claude -p` run ships on a fixed task, and at what cost? Each run starts from a
fresh copy of `bench/fixture`, gives Sonnet the same `bench/prompt.md`, then
grades the result with hidden tests and the expected file tree.

## Matrix

| condition | hook state at startup | runs |
|-----------|-----------------------|------|
| off       | hook silenced (`MAYA_STATE_DIR=/dev/null`) | 3 |
| lite      | `MAYA_DEFAULT_MODE=lite`  | 3 |
| full      | `MAYA_DEFAULT_MODE=full`  | 3 |
| ultra     | `MAYA_DEFAULT_MODE=ultra` | 3 |

```
for cond in off lite full ultra; do for n in 1 2 3; do bench/run.sh $cond $n; done; done
```

Each run writes `bench/out/<cond>-<n>/`: `proj/` (fixture after the run, git
history included), `run.jsonl` (stream-json with hook events), `run.err`,
`hidden.txt` (tap output of the hidden suite), `meta.json`, `score.json`. `out/` is git-ignored.

Every condition uses the global `~/.claude/settings.json`, so the other hooks
installed there run in all four conditions alike. Only the Maya state dir is
isolated per run; your interactive `~/.claude/.maya-active` is untouched.

## Cost

A real run bills API credits: up to 80 turns of Sonnet, plus every subagent Maya
spawns, with a 15 minute hard timeout. Full and ultra fan out more. Budget the
12-run matrix before starting it, and run `--dry-run` first:

```
bench/run.sh full 1 --dry-run
```

## Grade an existing jsonl

```
FIXTURE_DIR=bench/out/full-1/proj node --test --test-reporter=tap bench/hidden/ > bench/out/full-1/hidden.txt 2>&1
node bench/grade.js bench/out/full-1/run.jsonl --expected bench/expected-tree.json --hidden bench/out/full-1/hidden.txt
```

Add `--json` for `score.json`.

## TUI acceptance on the same fixture

```
rm -rf /tmp/maya-tui && cp -R bench/fixture /tmp/maya-tui && cd /tmp/maya-tui
git init -q && git add -A && git commit -q -m fixture
claude --model sonnet
```

Then `/maya full` (or any level), paste `bench/prompt.md`, and watch the
delegation live. Grade it the same way: run the hidden tests with
`FIXTURE_DIR=/tmp/maya-tui`, and compare the tree with `bench/expected-tree.json`.
