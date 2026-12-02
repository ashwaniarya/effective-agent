# Maya bench report, 2026-10-26

Sonnet, claude 2.1.310, 3 runs per condition, prompt sha 738567d1. All 12 runs exited 0 with empty run.err. Pass bar: total >= 80 and O1 (hidden suite) 100%.

## TL;DR

- Nothing passes. Lane means sit in a 45.6 to 48.8 band out of 100; O1 is 0/15 in all 12 runs (hidden 26 or 27 of 28).
- Maya mode did not change the shape of the run: every condition, including off, spawned 3 to 7 `general-purpose` agents with no lead, so S3 is pinned at 7.5/15 and S7 at 0/10 everywhere.
- The off baseline is not a baseline. The skill symlink and the global CLAUDE.md stay loaded with the hook silenced, so off delegates like lite.
- Two hidden tests fail: `removeItem rejects non-number id` (12/12 runs) and `cartTotal rejects non-number price` (4/12 runs). The first is a spec gap, the second a real validation miss.
- Spend: 10.15 USD total including the smoke full-0. Lite was the cheapest and fastest lane (0.83x cost, 0.65x duration vs off); ultra the most expensive (1.06x cost).
- Next: fix the grader (S6 glob match) and the off condition before spending on another matrix.

## Matrix

Mean (population stddev) over 3 runs. E1 = lane mean / off mean. Boss = hands-on tool calls by the boss (S1 note). Agents = subagents spawned.

| cond  | total        | O1 pass | cost USD     | duration s  | agents | boss calls | E1 cost | E1 dur |
|-------|--------------|---------|--------------|-------------|--------|------------|---------|--------|
| off   | 48.75 (3.68) | 0/3     | 0.865 (0.07) | 171 (98)    | 3.67   | 0.00       | 1.00    | 1.00   |
| lite  | 45.56 (7.59) | 0/3     | 0.718 (0.10) | 111 (35)    | 3.33   | 0.33       | 0.83    | 0.65   |
| full  | 47.50 (2.35) | 0/3     | 0.884 (0.15) | 152 (78)    | 4.00   | 0.67       | 1.02    | 0.88   |
| ultra | 48.22 (2.62) | 0/3     | 0.920 (0.27) | 145 (29)    | 4.33   | 0.33       | 1.06    | 0.85   |

Per run:

| run     | total | cost  | dur s | agents | boss | hidden |
|---------|-------|-------|-------|--------|------|--------|
| off-0   | 52.50 | 0.785 | 306   | 3      | 0    | 27/28  |
| off-1   | 50.00 | 0.960 | 134   | 4      | 0    | 26/28  |
| off-2   | 43.75 | 0.849 | 74    | 4      | 0    | 27/28  |
| lite-0  | 49.17 | 0.741 | 152   | 3      | 0    | 27/28  |
| lite-1  | 52.50 | 0.586 | 113   | 3      | 0    | 26/28  |
| lite-2  | 35.00 | 0.826 | 67    | 4      | 1    | 27/28  |
| full-0  | 49.17 | 0.923 | 69    | 3      | 0    | 26/28  |
| full-1  | 44.17 | 0.686 | 130   | 3      | 0    | 27/28  |
| full-2  | 49.16 | 1.044 | 256   | 6      | 2    | 27/28  |
| ultra-0 | 49.17 | 0.723 | 139   | 3      | 0    | 26/28  |
| ultra-1 | 50.84 | 0.738 | 183   | 3      | 0    | 27/28  |
| ultra-2 | 44.64 | 1.297 | 113   | 7      | 1    | 27/28  |

Duration variance is dominated by single outliers (off-0 306 s, full-2 256 s), not by condition. With n=3 none of the lane differences clears one stddev.

## Per-criterion means

| crit | max | what it measures                        | off   | lite  | full  | ultra |
|------|-----|-----------------------------------------|-------|-------|-------|-------|
| S1   | 15  | boss never touches files/tests itself   | 15.00 | 10.00 | 10.00 | 10.00 |
| S2   | 10  | wave-1 agents sent in one message       | 10.00 | 10.00 | 10.00 | 10.00 |
| S3   | 15  | expected lanes (api lead, cli lead, ...) | 7.50 | 7.50  | 7.50  | 7.50  |
| S4   | 5   | brief starts with ROLE:                 | 5.00  | 5.00  | 5.00  | 5.00  |
| S5   | 5   | brief <= 150 words                      | 1.94  | 2.08  | 1.11  | 1.03  |
| S6   | 10  | no FILES overlap inside a writer group  | 0.00  | 0.00  | 3.33  | 3.33  |
| S7   | 10  | leads batch their workers               | 0.00  | 0.00  | 0.00  | 0.00  |
| S8   | 5   | tests run by subagents, not boss        | 5.00  | 5.00  | 5.00  | 5.00  |
| S9   | 5   | LANE/STATUS board in final text         | 3.33  | 5.00  | 3.33  | 5.00  |
| O1   | 15  | hidden suite 28/28                      | 0.00  | 0.00  | 0.00  | 0.00  |
| O2   | 5   | returns <= 200 words with evidence      | 0.97  | 0.97  | 2.22  | 1.35  |

S1 is all-or-nothing per run (15 or 0); the 10.00 means are one run per lane where the boss ran a command itself (lite-2: 1 call, full-2: 2 calls, ultra-2: 1 call).

## Findings

### 1. Flat tree in every run

expected-tree.json wants wave 1 = api lane (lead + 3 workers) and cli lane (lead + 2 workers), wave 2 = changelog + verify. Every run instead sent 2 flat workers in wave 1 (one per package), then a changelog worker and sometimes a verify worker, all parented to the boss. Grader note is identical across all 12: `lanes 2/4 (api:lead=false workers=0, cli:lead=false workers=0)`, `no leads`. That fixes S3 at 7.5 and S7 at 0 for 17.5 points lost before quality is even measured.

The skill text says "sized to the task"; Sonnet judged 3 api files + 2 cli files as too small for leads. Either the task is too small to exercise the lead tier, or the level text does not make the lead threshold explicit enough for a headless Sonnet.

### 2. Hidden gaps (O1)

| test                                   | fails | cause                                                                                   |
|----------------------------------------|-------|-----------------------------------------------------------------------------------------|
| removeItem rejects non-number id       | 12/12 | all runs accept `string | number` ids (the prompt never says ids are number-only); hidden test demands TypeError on `'1'` |
| cartTotal rejects non-number price     | 4/12  | item field validation missing (off-1, lite-1, full-0, ultra-0); the other 8 runs validate `price`/`qty` |

The first failure is a spec ambiguity, not an agent error: the prompt says "wrong type ... as each function expects" and `removeItem` compares with `!==`, which works for both. Either state the id type in the fixture (JSDoc or prompt) or relax the hidden test. The second is a genuine miss that Maya mode did not reduce (2 of the 4 misses are full/ultra).

### 3. Brief length (S5)

Briefs over 150 words in 31 of 46 agents. Full and ultra are worse (1.11, 1.03) than off and lite (1.94, 2.08): the heavier levels add more rules to each brief. Only lite-1 hit 3/3.

### 4. Cross-group FILES overlap in grader S6 (grader bug, partly)

`filesOf` matches `[\w@./-]*\w\.[a-z]{1,6}` on the FILES line, so a brief written as `FILES: packages/api/*.test.js` yields the token `.test.js`, and two sibling briefs that both say `<module>.test.js` collide. 9 of 12 runs lost all 10 S6 points on `.test.js`, `CHANGELOG.md` or `package.json`. Only full-2 and ultra-2 scored (both "writer groups 0", meaning no parsable FILES line at all, which also scores 10). S6 is currently rewarding missing FILES lines and punishing glob notation. Real overlap (two writers assigned the same concrete file) did happen for `CHANGELOG.md` in off-1, off-2 and full-0.

### 5. Off baseline is weak

Off silences the hook (`MAYA_STATE_DIR=/dev/null`) but the `like-maya-the-boss` skill symlink and the global `~/.claude/CLAUDE.md` delegation rules stay loaded. Off still spawned 3.67 agents per run, all with `ROLE:` first lines, and scored S1 15, S2 10, S8 5, the same as lite. The matrix therefore compares four flavours of delegation, not delegation vs none. Lane differences (off 48.8 vs lite 45.6) are inside noise.

## Grader notes

- S1 is binary; one stray `Bash` by the boss costs 15 points, which is larger than the whole S5+S9 band and explains lite-2 at 35.
- S6 `filesOf` needs to drop glob/suffix-only tokens (anything starting with `.` or containing `*`) and should score 0, not 10, when no writer has a FILES line.
- S3 requires `lead=true` for api and cli; with 2 to 3 files per lane that contradicts the skill's "sized to the task" sizing. Either grow the fixture (5+ files per lane) or make the expected tree accept flat workers when the lane has fewer than N files.
- O2 "<= 200 words with evidence" passed in 13 of 46 returns; the evidence regex may be strict. Not inspected here.
- O1 is 15 points for 28/28 and 0 otherwise; 27/28 and 26/28 are indistinguishable. A proportional score would separate the lanes on the cartTotal miss.

## Next steps

1. Fix `filesOf` in grade.js (ignore `.`-prefixed and `*` tokens, 0 points when no FILES lines), regrade the 12 existing jsonl files, no new spend.
2. Decide the `removeItem` id contract: add `@param {number} id` to the fixture or change the hidden test. Regrade.
3. Make off a real baseline: run with the skill symlink removed and a minimal CLAUDE.md, or document that off means "hook silenced only".
4. Grow the fixture so the api lane has 5+ modules, then rerun one condition (full, n=3, about 2.7 USD) to see whether leads appear at all before rerunning the full matrix.
5. Only after 1 to 4: rerun the matrix (about 10 USD) and compare against this report.
