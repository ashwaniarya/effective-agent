'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SCRIPT = path.join(__dirname, 'maya-mode.js');

function tempDir(label) {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'maya-' + label + '-'));
}

function run(event, payload, extraEnv) {
  const env = { PATH: process.env.PATH, HOME: extraEnv.HOME || tempDir('home') };
  Object.assign(env, extraEnv);
  const result = spawnSync(process.execPath, [SCRIPT, event], { input: JSON.stringify(payload || {}), env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result;
}

function stateFile(dir) {
  return path.join(dir, '.maya-active');
}

test('1. session-start startup writes full and prints the ruleset (Claude)', () => {
  const state = tempDir('state');
  const out = run('session-start', { source: 'startup' }, { MAYA_STATE_DIR: state }).stdout;
  assert.equal(fs.readFileSync(stateFile(state), 'utf8').trim(), 'full');
  assert.match(out, /^MAYA MODE ACTIVE — level: full/);
  assert.match(out, /\| \*\*full\*\* \|/);
  assert.doesNotMatch(out, /\| \*\*lite\*\* \|/);
  assert.doesNotMatch(out, /^---/m);
});

test('1b. session-start compact keeps the stored level; resume while off prints nothing', () => {
  const state = tempDir('state');
  fs.writeFileSync(stateFile(state), 'ultra\n');
  const out = run('session-start', { source: 'compact' }, { MAYA_STATE_DIR: state }).stdout;
  assert.match(out, /level: ultra/);
  fs.unlinkSync(stateFile(state));
  assert.equal(run('session-start', { source: 'resume' }, { MAYA_STATE_DIR: state }).stdout, '');
});

test('2. prompt /maya ultra switches the level', () => {
  const state = tempDir('state');
  fs.writeFileSync(stateFile(state), 'full\n');
  const parsed = JSON.parse(run('prompt', { prompt: '/maya ultra' }, { MAYA_STATE_DIR: state }).stdout);
  assert.equal(fs.readFileSync(stateFile(state), 'utf8').trim(), 'ultra');
  assert.equal(parsed.systemMessage, 'Maya level: ultra');
  assert.match(parsed.hookSpecificOutput.additionalContext, /^MAYA MODE CHANGED — level: ultra/);
  assert.match(parsed.hookSpecificOutput.additionalContext, /\| \*\*ultra\*\* \|/);
});

test('3. prompt "stop maya" removes the state file', () => {
  const state = tempDir('state');
  fs.writeFileSync(stateFile(state), 'full\n');
  const parsed = JSON.parse(run('prompt', { prompt: 'Stop Maya!' }, { MAYA_STATE_DIR: state }).stdout);
  assert.equal(fs.existsSync(stateFile(state)), false);
  assert.match(parsed.systemMessage, /^MAYA MODE OFF/);
  assert.equal(run('prompt', { prompt: 'what next' }, { MAYA_STATE_DIR: state }).stdout, '');
});

test('4. plain prompt while active prints the one-line reminder', () => {
  const state = tempDir('state');
  fs.writeFileSync(stateFile(state), 'full\n');
  const out = run('prompt', { prompt: 'add a login page' }, { MAYA_STATE_DIR: state }).stdout;
  assert.match(out, /^MAYA MODE ACTIVE \(full\)/);
  assert.match(out, /one worker, no lead/);
  assert.equal(out.split('\n').length, 1);
});

test('5. subagent while active gets the role line as JSON; off gets nothing', () => {
  const state = tempDir('state');
  fs.writeFileSync(stateFile(state), 'full\n');
  const parsed = JSON.parse(run('subagent', {}, { MAYA_STATE_DIR: state }).stdout);
  assert.equal(parsed.hookSpecificOutput.hookEventName, 'SubagentStart');
  assert.match(parsed.hookSpecificOutput.additionalContext, /ROLE/);
  fs.unlinkSync(stateFile(state));
  assert.equal(run('subagent', {}, { MAYA_STATE_DIR: state }).stdout, '');
});

test('6. Cursor: prompt gives additional_context + continue, off gives empty stdout', () => {
  const home = tempDir('home');
  const state = path.join(home, '.cursor');
  fs.mkdirSync(state);
  fs.writeFileSync(stateFile(state), 'lite\n');
  const cursorEnv = { HOME: home, CURSOR_VERSION: '1.0', CURSOR_PROJECT_DIR: tempDir('project') };
  const parsed = JSON.parse(run('prompt', { prompt: 'refactor' }, cursorEnv).stdout);
  assert.equal(parsed.continue, true);
  assert.match(parsed.additional_context, /MAYA MODE ACTIVE \(lite\)/);
  fs.unlinkSync(stateFile(state));
  assert.equal(run('prompt', { prompt: 'refactor' }, cursorEnv).stdout, '');
});

test('6b. Cursor: rule file present means no injection, only a notice at session start', () => {
  const home = tempDir('home');
  const project = tempDir('project');
  fs.mkdirSync(path.join(project, '.cursor', 'rules'), { recursive: true });
  fs.writeFileSync(path.join(project, '.cursor', 'rules', 'maya.mdc'), 'x');
  const cursorEnv = { HOME: home, CURSOR_VERSION: '1.0', CURSOR_PROJECT_DIR: project };
  const start = JSON.parse(run('session-start', { source: 'startup' }, cursorEnv).stdout);
  assert.match(start.additional_context, /rule file/);
  assert.equal(run('prompt', { prompt: 'hi' }, cursorEnv).stdout, '');
});

test('7. Codex: PLUGIN_DATA picks the state dir, output is hookSpecificOutput without systemMessage', () => {
  const pluginData = tempDir('codex');
  const parsed = JSON.parse(run('session-start', { source: 'startup' }, { PLUGIN_DATA: pluginData }).stdout);
  assert.equal(parsed.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(parsed.hookSpecificOutput.additionalContext, /MAYA MODE ACTIVE/);
  assert.equal('systemMessage' in parsed, false);
  assert.equal(fs.readFileSync(stateFile(pluginData), 'utf8').trim(), 'full');
  const quiet = JSON.parse(run('prompt', { prompt: '/maya off' }, { PLUGIN_DATA: pluginData }).stdout);
  assert.match(quiet.hookSpecificOutput.additionalContext, /OFF/);
  assert.deepEqual(JSON.parse(run('prompt', { prompt: 'hi' }, { PLUGIN_DATA: pluginData }).stdout), {});
});

test('8. Copilot: session-start gives additionalContext, prompt always gives {}', () => {
  const pluginData = tempDir('copilot');
  const start = JSON.parse(run('session-start', { source: 'startup' }, { COPILOT_PLUGIN_DATA: pluginData }).stdout);
  assert.match(start.additionalContext, /MAYA MODE ACTIVE/);
  const prompt = JSON.parse(run('prompt', { prompt: '/maya lite' }, { COPILOT_PLUGIN_DATA: pluginData }).stdout);
  assert.deepEqual(prompt, {});
  assert.equal(fs.readFileSync(stateFile(pluginData), 'utf8').trim(), 'lite');
});

test('MAYA_DEFAULT_MODE sets the startup level; unknown event exits 0 quietly', () => {
  const state = tempDir('state');
  run('session-start', { source: 'startup' }, { MAYA_STATE_DIR: state, MAYA_DEFAULT_MODE: 'LITE' });
  assert.equal(fs.readFileSync(stateFile(state), 'utf8').trim(), 'lite');
  const result = run('bogus', {}, { MAYA_STATE_DIR: state });
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /unknown event/);
});

test('10. AGENTS.md and the Cursor rule equal the built SKILL.md body', () => {
  const build = require('../scripts/build-agents-md.js');
  assert.equal(fs.readFileSync(build.agentsPath, 'utf8'), build.buildAgentsMd());
  assert.equal(fs.readFileSync(build.cursorRulePath, 'utf8'), build.buildCursorRule());
  assert.match(fs.readFileSync(build.cursorRulePath, 'utf8'), /^---\ndescription:[^\n]+\nglobs:\nalwaysApply: true\n---\n\n# Maya/);
});

const FIXTURES = path.join(__dirname, 'fixtures');
const { aggregate } = require('./maya-mode.js');

test('11. subagent-stop appends one metrics row parsed from the agent transcript', () => {
  const state = tempDir('state');
  const payload = { session_id: 'sess-1', agent_id: 'agent-1', agent_type: 'general-purpose', agent_transcript_path: path.join(FIXTURES, 'agent-transcript.jsonl') };
  assert.equal(run('subagent-stop', payload, { MAYA_STATE_DIR: state }).stdout, '');
  const rows = fs.readFileSync(path.join(state, 'maya-metrics.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(rows.length, 1);
  const { ts, ...row } = rows[0];
  assert.ok(Number.isFinite(Date.parse(ts)));
  assert.deepEqual(row, {
    session_id: 'sess-1', agent_id: 'agent-1', model: 'claude-haiku-4-5', duration_ms: 10000, tool_calls: 2,
    input_tokens: 3505, output_tokens: 150, status: 'DONE', evidence: true, words: 13, role: 'worker', difficulty: 5, misroute: false,
  });
});

test('11b. subagent-stop with a missing transcript exits 0, prints nothing, writes no row', () => {
  const state = tempDir('state');
  const result = run('subagent-stop', { agent_id: 'x', agent_transcript_path: path.join(state, 'nope.jsonl') }, { MAYA_STATE_DIR: state });
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /^maya-mode: \S/);
  assert.equal(fs.existsSync(path.join(state, 'maya-metrics.jsonl')), false);
  assert.equal(run('subagent-stop', {}, { MAYA_STATE_DIR: state }).stdout, '');
});

test('11c. misroute is true only for BLOCKED or unverified runs above the model floor; D outside 1-5 is ignored', () => {
  const state = tempDir('state');
  const misrouteFor = (model, brief, finalText) => {
    const transcript = path.join(state, 'transcript.jsonl');
    fs.writeFileSync(transcript, [
      { type: 'user', timestamp: '2026-10-30T10:00:00.000Z', message: { content: brief } },
      { type: 'assistant', uuid: 'a1', timestamp: '2026-10-30T10:00:01.000Z', message: { model, content: [{ type: 'text', text: finalText }] } },
    ].map((row) => JSON.stringify(row)).join('\n'));
    fs.rmSync(path.join(state, 'maya-metrics.jsonl'), { force: true });
    run('subagent-stop', { agent_transcript_path: transcript }, { MAYA_STATE_DIR: state });
    return JSON.parse(fs.readFileSync(path.join(state, 'maya-metrics.jsonl'), 'utf8'));
  };
  assert.equal(misrouteFor('claude-haiku-4-5', 'ROLE: worker\nDIFFICULTY: D=5', 'STATUS: BLOCKED').misroute, true);
  assert.equal(misrouteFor('claude-haiku-4-5', 'ROLE: worker\nDIFFICULTY: D=5', 'STATUS: DONE').misroute, false);
  assert.equal(misrouteFor('claude-haiku-4-5', 'ROLE: worker\nDIFFICULTY: D=5', 'no status line').misroute, true);
  assert.equal(misrouteFor('claude-haiku-4-5', 'ROLE: worker\nDIFFICULTY: D=2', 'STATUS: BLOCKED').misroute, false);
  const outOfRange = misrouteFor('claude-haiku-4-5', 'ROLE: worker\nDIFFICULTY: D=9', 'STATUS: BLOCKED');
  assert.equal(outOfRange.difficulty, null);
  assert.equal(outOfRange.misroute, false);
});

test('12. aggregate groups by model and role with hand-computed rates and percentiles', () => {
  const rows = fs.readFileSync(path.join(FIXTURES, 'metrics-6.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  const byKey = Object.fromEntries(aggregate(rows).map((group) => [group.key, group]));
  assert.deepEqual(byKey['model:claude-sonnet-5-5'], { key: 'model:claude-sonnet-5-5', n: 3, evidence_rate: 2 / 3, blocked_rate: 1 / 3, misroute_rate: 1 / 3, p50_ms: 2000, p95_ms: 3000, tokens: 660 });
  assert.deepEqual(byKey['model:claude-haiku-4-5'], { key: 'model:claude-haiku-4-5', n: 3, evidence_rate: 2 / 3, blocked_rate: 1 / 3, misroute_rate: 1 / 3, p50_ms: 1500, p95_ms: 6000, tokens: 198 });
  assert.deepEqual(byKey['role:worker'], { key: 'role:worker', n: 4, evidence_rate: 0.5, blocked_rate: 0.25, misroute_rate: 0.5, p50_ms: 1000, p95_ms: 6000, tokens: 451 });
  assert.deepEqual(byKey['role:lead'], { key: 'role:lead', n: 2, evidence_rate: 1, blocked_rate: 0.5, misroute_rate: 0, p50_ms: 1500, p95_ms: 2000, tokens: 407 });
});

test('13. prompt /maya stats prints the table from the state dir; empty state says so', () => {
  const state = tempDir('state');
  assert.match(JSON.parse(run('prompt', { prompt: '/maya stats' }, { MAYA_STATE_DIR: state }).stdout).systemMessage, /^MAYA STATS: no agent runs/);
  fs.copyFileSync(path.join(FIXTURES, 'metrics-6.jsonl'), path.join(state, 'maya-metrics.jsonl'));
  const out = JSON.parse(run('prompt', { prompt: 'maya stats' }, { MAYA_STATE_DIR: state }).stdout).systemMessage;
  assert.match(out, /^MAYA STATS \(6 runs/);
  assert.match(out, /role:worker\s+4\s+50%\s+25%\s+50%\s+1000\s+6000\s+451/);
  assert.match(out, /model:claude-haiku-4-5\s+3\s+67%\s+33%\s+33%\s+1500\s+6000\s+198/);
});

test('13b. prompt /maya stats skips corrupt metrics lines and aggregates the rest', () => {
  const state = tempDir('state');
  const lines = fs.readFileSync(path.join(FIXTURES, 'metrics-6.jsonl'), 'utf8').trim().split('\n');
  fs.writeFileSync(path.join(state, 'maya-metrics.jsonl'), [lines[0], 'not json {', ...lines.slice(1)].join('\n') + '\n');
  const out = JSON.parse(run('prompt', { prompt: 'maya stats' }, { MAYA_STATE_DIR: state }).stdout).systemMessage;
  assert.match(out, /^MAYA STATS \(6 runs/);
  assert.match(out, /role:worker\s+4\s+50%\s+25%\s+50%\s+1000\s+6000\s+451/);
});

test('14. /maya stats and level switches reach the user via systemMessage; stats also reach the model with a show-verbatim instruction', () => {
  const state = tempDir('state');
  fs.copyFileSync(path.join(FIXTURES, 'metrics-6.jsonl'), path.join(state, 'maya-metrics.jsonl'));
  const stats = JSON.parse(run('prompt', { prompt: '/maya stats' }, { MAYA_STATE_DIR: state }).stdout);
  assert.match(stats.systemMessage, /^MAYA STATS \(6 runs/);
  assert.equal(stats.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.ok(stats.hookSpecificOutput.additionalContext.startsWith(stats.systemMessage));
  assert.match(stats.hookSpecificOutput.additionalContext, /verbatim in a code block/);
  const switched = JSON.parse(run('prompt', { prompt: '/maya lite' }, { MAYA_STATE_DIR: state }).stdout);
  assert.match(switched.systemMessage, /lite/);
  assert.equal(switched.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
});

test('14b. Codex keeps stats as additionalContext, no systemMessage', () => {
  const parsed = JSON.parse(run('prompt', { prompt: '/maya stats' }, { PLUGIN_DATA: tempDir('codex') }).stdout);
  assert.match(parsed.hookSpecificOutput.additionalContext, /^MAYA STATS/);
  assert.equal('systemMessage' in parsed, false);
});

test('15. capability floors: opus and inherit floor 5, unknown model floors strictest, haiku-5-5 matches haiku', () => {
  const state = tempDir('state');
  const misrouteFor = (model, difficulty) => {
    const transcript = path.join(state, 'transcript.jsonl');
    fs.writeFileSync(transcript, [
      { type: 'user', timestamp: '2026-10-30T10:00:00.000Z', message: { content: 'ROLE: worker\nDIFFICULTY: D=' + difficulty } },
      { type: 'assistant', uuid: 'a1', timestamp: '2026-10-30T10:00:01.000Z', message: { model, content: [{ type: 'text', text: 'STATUS: BLOCKED' }] } },
    ].map((row) => JSON.stringify(row)).join('\n'));
    fs.rmSync(path.join(state, 'maya-metrics.jsonl'), { force: true });
    run('subagent-stop', { agent_transcript_path: transcript }, { MAYA_STATE_DIR: state });
    return JSON.parse(fs.readFileSync(path.join(state, 'maya-metrics.jsonl'), 'utf8')).misroute;
  };
  assert.equal(misrouteFor('claude-opus-4-7', 5), false);
  assert.equal(misrouteFor('inherit', 5), false);
  assert.equal(misrouteFor('claude-haiku-5-5', 3), true);
  assert.equal(misrouteFor('claude-sonnet-5-5', 5), true);
  assert.equal(misrouteFor('mystery-model-1', 3), true);
  assert.equal(misrouteFor('', 3), true);
});

test('16. duration_ms uses SubagentStart to SubagentStop time when a start mark exists, else the transcript span', () => {
  const state = tempDir('state');
  const payload = { agent_id: 'agent-9', agent_transcript_path: path.join(FIXTURES, 'agent-transcript.jsonl') };
  const readRow = () => JSON.parse(fs.readFileSync(path.join(state, 'maya-metrics.jsonl'), 'utf8').trim().split('\n').pop());
  run('subagent', { agent_id: 'agent-9' }, { MAYA_STATE_DIR: state });
  const markFile = path.join(state, 'maya-starts', 'agent-9');
  assert.ok(Number.isFinite(Number(fs.readFileSync(markFile, 'utf8'))));
  fs.writeFileSync(markFile, String(Date.now() - 60000));
  run('subagent-stop', payload, { MAYA_STATE_DIR: state });
  const measured = readRow().duration_ms;
  assert.ok(measured >= 60000 && measured < 70000, String(measured));
  assert.equal(fs.existsSync(markFile), false);
  run('subagent-stop', payload, { MAYA_STATE_DIR: state });
  assert.equal(readRow().duration_ms, 10000);
});

test('17. subagent start deletes start marks older than 24 hours and keeps fresh ones', () => {
  const state = tempDir('state');
  const startsDir = path.join(state, 'maya-starts');
  fs.mkdirSync(startsDir, { recursive: true });
  const staleMark = path.join(startsDir, 'stale');
  const freshMark = path.join(startsDir, 'fresh');
  fs.writeFileSync(staleMark, '1');
  fs.writeFileSync(freshMark, '1');
  const twoDaysAgo = new Date(Date.now() - 48 * 3600 * 1000);
  fs.utimesSync(staleMark, twoDaysAgo, twoDaysAgo);
  run('subagent', { agent_id: 'agent-new' }, { MAYA_STATE_DIR: state });
  assert.equal(fs.existsSync(staleMark), false);
  assert.equal(fs.existsSync(freshMark), true);
  assert.equal(fs.existsSync(path.join(startsDir, 'agent-new')), true);
});
