# like-maya-the-boss

Boss mode for every AI coding agent. When Maya is on, the main agent never does the work itself: it splits each task into 2-3 independent lanes, briefs a lead per lane in **one** message, each lead runs 2-3 workers, and the boss verifies evidence before saying "done". 5-10 agents per wave at the default level.

```
                 ┌────────── BOSS (main agent) ──────────┐   decisions, lane split, verify, report
                 │                 │                     │   touches no file itself
              LEAD A            LEAD B               LEAD C   one lane each, brief ≤150 words
             ┌──┼──┐           ┌──┼──┐              ┌──┼──┐
             W  W  W           W  W  W              W  W  W   leaf workers: never spawn, evidence or BLOCKED
```

Persistent: survives turns, resume and compaction. Only pure conversation is answered directly.

## Levels

| Level | Tree | Agents per wave |
|---|---|---|
| `lite` | boss → 2-3 leads, no workers | 2-3 |
| `full` (default) | boss → 2-3 leads → 2-3 workers each | 5-10 |
| `ultra` | boss → 3 leads → 3-4 workers each + a reviewer lead | 10-15 |

Switch: `/maya lite|full|ultra|off`. Also off: "stop maya", "normal mode". Default level: `MAYA_DEFAULT_MODE=lite|full|ultra`.

## Install

One ruleset (`skills/like-maya-the-boss/SKILL.md`): roles, difficulty-based model routing (D1-5, capability floors) and metrics (E, B, F, V, M, H, W, T, $) that every return reports. Thin adapters per host. `AGENTS.md` and `.cursor/rules/maya.mdc` are built copies (`npm run build`).

Run every command below from this folder (`cd maya` after cloning the repo). Plugin installs that take a repo (Copilot CLI, Codex, Claude plugin) need this `maya/` folder as the plugin root.

| Host | Install | Levels persist | Status |
|---|---|---|---|
| Claude Code | `node scripts/install.js` (hooks into `~/.claude/settings.json` + skill symlink) | yes | tested |
| OpenCode | `~/.config/opencode/opencode.json`: `"plugin": ["file:///abs/path/like-maya-the-boss/.opencode/plugins/maya.mjs"]` (singular key; the plural `plugins` loader ignores it) | yes (`~/.local/state/opencode/maya-active`) | tested on 1.18.18 via `opencode run`: rules injected, `maya lite` / `/maya ultra` / `stop maya` persist; TUI `/maya` command untested |
| Cursor | `node scripts/install.js --cursor` (`~/.cursor/hooks.json`), or copy `.cursor/rules/maya.mdc` into a project (always-on full) | yes via hooks | untested on host |
| Codex | `codex plugin install <this repo>` (`.codex-plugin`) or copy the skill into `~/.codex/skills` | yes (`PLUGIN_DATA`) | untested on host |
| Copilot CLI | `copilot plugin install <this repo>` (`hooks/copilot-hooks.json`) | session start only | untested on host |
| Qoder / CodeBuddy | Claude-format plugin as is | yes | untested on host |
| Gemini CLI / Qwen | `gemini extensions install <this repo>` (`gemini-extension.json` → `AGENTS.md`) | no, always-on full | untested on host |
| Kimi, Goose, Muse, Antigravity, Grok, Pi, Hermes | drop `AGENTS.md` in the project, or copy `SKILL.md` into the host's skills folder | no, always-on full | untested on host |

Uninstall: `node scripts/install.js --uninstall [--cursor]`. Only entries that run this checkout's `hooks/maya-mode.js` are added or removed.

Hosts without a subagent tool fall back to solo: same lane split, briefs and return format, lanes run one after another, report opens with `workers: solo`.

## Develop

```bash
cd maya
npm test
```

```bash
npm run build
```

## Composition

Ponytail decides code size, caveman decides prose, Maya decides who does the work. They stack.

MIT
