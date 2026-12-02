#!/usr/bin/env node
'use strict';
// Usage: node hooks/maya-mode.js <session-start|prompt|subagent|subagent-stop>
// Reads the host's hook payload on stdin, keeps the level in one state file,
// prints the ruleset in the shape the detected host expects. Exits 0 always.
const fs = require('fs');
const os = require('os');
const path = require('path');

const LEVELS = ['lite', 'full', 'ultra'];
const EVENT_NAMES = { 'session-start': 'SessionStart', prompt: 'UserPromptSubmit', subagent: 'SubagentStart', 'subagent-stop': 'SubagentStop' };
const SKILL_PATH = path.join(__dirname, '..', 'skills', 'like-maya-the-boss', 'SKILL.md');
const COMMAND = /^[/]?(?:maya|like-maya-the-boss)\s+(lite|full|ultra|on|off)\b/i;
const DEACTIVATE = /^(?:stop maya|normal mode)[.!?\s]*$/i;
const STATS = /^[/]?(?:maya|like-maya-the-boss)\s+stats\b/i;
const MODEL_FLOOR = { haiku: 2, sonnet: 4, opus: 5, inherit: 5 };
const UNKNOWN_MODEL_FLOOR = 2;
const STALE_START_MARK_MS = 24 * 60 * 60 * 1000;

const REMINDER = {
  lite: 'MAYA MODE ACTIVE (lite). All tool work goes to agents, pure chat you answer yourself. Flat tree, 2-3 workers max; one job → one worker. Every fan-out in ONE message, independent lanes, brief ≤150 words, evidence before "done".',
  full: 'MAYA MODE ACTIVE (full). All tool work goes to agents, pure chat you answer yourself. Size the tree to the task: one job → one worker, no lead; leads only where a lane splits. Every fan-out in ONE message, independent lanes, brief ≤150 words, evidence before "done".',
  ultra: 'MAYA MODE ACTIVE (ultra). All tool work goes to agents, pure chat you answer yourself. 3 leads × 3-4 workers plus a reviewer lead is the upper bound; size to the task, one job → one worker. Every fan-out in ONE message, independent lanes, brief ≤150 words, evidence before "done".',
};
const SUBAGENT_LINE = 'You work under Maya. Your brief names your ROLE: lead = split your lane into 2-3 workers in ONE message, verify, integrate; worker = never spawn. Return ≤200 words: STATUS, files, evidence, concerns.';
const STATS_INSTRUCTION = 'Show the Maya stats above to the user verbatim in a code block and do nothing else.';
const CURSOR_RULE_NOTICE = 'Maya rule file is active (.cursor/rules/maya.mdc), level fixed at full. Delete that file to switch levels with /maya.';

const env = process.env;

function isVsCodeCopilotRoot(root) {
  if (!root) return false;
  return root.split(/[\\/]/).includes('agent-plugins') && root.toLowerCase().includes('.vscode');
}
const isCopilot = Boolean(env.COPILOT_PLUGIN_DATA) || isVsCodeCopilotRoot(env.CLAUDE_PLUGIN_ROOT);
const isCodex = !isCopilot && Boolean(env.PLUGIN_DATA);
const isQoder = !isCopilot && !isCodex && Boolean(env.QODER_SESSION_ID);
const isCodeBuddy = !isCopilot && !isCodex && !isQoder && Boolean(env.CODEBUDDY_PLUGIN_ROOT);
const isCursor = !isCopilot && !isCodex && !isQoder && !isCodeBuddy && Boolean(env.CURSOR_VERSION);

function claudeDir() {
  return env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

function stateDir() {
  if (env.MAYA_STATE_DIR) return env.MAYA_STATE_DIR;
  if (isCodex) return env.PLUGIN_DATA;
  if (isCopilot) return env.COPILOT_PLUGIN_DATA || claudeDir();
  if (isQoder) return env.QODER_CONFIG_DIR || path.join(os.homedir(), '.qoder');
  if (isCodeBuddy) return env.CODEBUDDY_CONFIG_DIR || path.join(os.homedir(), '.codebuddy');
  if (isCursor) return path.join(os.homedir(), '.cursor');
  return claudeDir();
}

const statePath = path.join(stateDir(), '.maya-active');
const metricsPath = path.join(stateDir(), 'maya-metrics.jsonl');

function normalizeLevel(value) {
  const level = String(value || '').trim().toLowerCase();
  return LEVELS.includes(level) ? level : null;
}

function defaultLevel() {
  return normalizeLevel(env.MAYA_DEFAULT_MODE) || 'full';
}

function readLevel() {
  try { return normalizeLevel(fs.readFileSync(statePath, 'utf8')); } catch (error) { return null; }
}

function writeLevel(level) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, level + '\n');
}

function clearLevel() {
  try { fs.unlinkSync(statePath); } catch (error) {}
}

function rulesFor(level) {
  const body = fs.readFileSync(SKILL_PATH, 'utf8').replace(/^---[\s\S]*?---\s*/, '');
  const filtered = body.split('\n').filter((line) => {
    const row = line.match(/^\|\s*\*\*(\S+?)\*\*\s*\|/);
    return !row || row[1] === level;
  }).join('\n');
  return 'MAYA MODE ACTIVE — level: ' + level + '\n\n' + filtered;
}

function cursorRuleExists() {
  const projectDir = env.CURSOR_PROJECT_DIR || process.cwd();
  return fs.existsSync(path.join(projectDir, '.cursor', 'rules', 'maya.mdc'));
}

function readPayload() {
  try { return JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch (error) { return {}; }
}

function writeOut(text) {
  fs.writeSync(1, text);
}

function emit(eventName, context, userMessage) {
  const hostText = context || userMessage;
  if (isCopilot) {
    writeOut(JSON.stringify(eventName === 'SessionStart' && hostText ? { additionalContext: hostText } : {}));
    return;
  }
  if (isCodex || isQoder || isCodeBuddy) {
    writeOut(JSON.stringify(hostText ? { hookSpecificOutput: { hookEventName: eventName, additionalContext: hostText } } : {}));
    return;
  }
  if (isCursor) {
    if (!hostText) return;
    const output = { additional_context: hostText };
    if (eventName === 'UserPromptSubmit') output.continue = true;
    writeOut(JSON.stringify(output));
    return;
  }
  if (!hostText) return;
  if (eventName === 'UserPromptSubmit' && userMessage) {
    const output = { systemMessage: userMessage };
    if (context) output.hookSpecificOutput = { hookEventName: eventName, additionalContext: context };
    writeOut(JSON.stringify(output));
    return;
  }
  if (eventName === 'SubagentStart') {
    writeOut(JSON.stringify({ hookSpecificOutput: { hookEventName: eventName, additionalContext: context } }));
    return;
  }
  writeOut(context);
}

function textOf(message) {
  const content = message && message.content;
  if (typeof content === 'string') return content;
  return Array.isArray(content) ? content.filter((block) => block.type === 'text').map((block) => block.text).join('\n') : '';
}

function parseJsonLines(text) {
  return text.split('\n').flatMap((line) => { try { return [JSON.parse(line)]; } catch (error) { return []; } });
}

function metricsRow(payload, transcript, startedAtMs) {
  const rows = parseJsonLines(transcript);
  const brief = textOf((rows.find((row) => row.type === 'user') || {}).message);
  const assistant = rows.filter((row) => row.type === 'assistant' && row.message);
  const finalText = assistant.map((row) => textOf(row.message)).reverse().find(Boolean) || '';
  const stamps = rows.map((row) => Date.parse(row.timestamp)).filter(Number.isFinite);
  const model = (assistant.find((row) => row.message.model) || { message: {} }).message.model || '';
  const difficulty = Number((brief.match(/DIFFICULTY:\s*D=([1-5])(?!\d)/i) || [])[1]);
  const family = Object.keys(MODEL_FLOOR).find((name) => model.includes(name));
  const floor = family ? MODEL_FLOOR[family] : UNKNOWN_MODEL_FLOOR;
  const reported = (finalText.match(/STATUS\W{0,6}(DONE|BLOCKED)\b/i) || [])[1];
  const status = reported ? reported.toUpperCase() : 'unverified';
  // sibling content blocks of one API response repeat the same usage: count each requestId once
  const counted = new Set();
  let inputTokens = 0;
  let outputTokens = 0;
  for (const row of assistant) {
    const key = row.requestId || row.uuid;
    if (counted.has(key)) continue;
    counted.add(key);
    const usage = row.message.usage || {};
    inputTokens += (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) + (usage.cache_read_input_tokens || 0);
    outputTokens += usage.output_tokens || 0;
  }
  return {
    ts: new Date().toISOString(),
    session_id: payload.session_id || (rows[0] || {}).sessionId || '',
    agent_id: payload.agent_id || (rows[0] || {}).agentId || '',
    model,
    duration_ms: Number.isFinite(startedAtMs) ? Date.now() - startedAtMs : stamps.length ? Math.max(...stamps) - Math.min(...stamps) : 0,
    tool_calls: assistant.reduce((count, row) => count + (Array.isArray(row.message.content) ? row.message.content.filter((block) => block.type === 'tool_use').length : 0), 0),
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    status,
    evidence: /[\w./-]+\.\w+:\d+/.test(finalText) || /diff --stat/.test(finalText) || /```[\s\S]*```/.test(finalText),
    words: finalText.split(/\s+/).filter(Boolean).length,
    role: ((brief.match(/ROLE:\s*(\w+)/i) || [])[1] || '').toLowerCase(),
    difficulty: Number.isFinite(difficulty) ? difficulty : null,
    misroute: status !== 'DONE' && Number.isFinite(difficulty) && difficulty > floor,
  };
}

function percentile(sorted, quantile) {
  return sorted[Math.max(0, Math.ceil(sorted.length * quantile) - 1)];
}

function aggregate(rows) {
  const groups = {};
  for (const row of rows) {
    for (const key of ['model:' + row.model, 'role:' + row.role]) (groups[key] = groups[key] || []).push(row);
  }
  return Object.entries(groups).map(([key, group]) => {
    const rate = (pick) => group.filter(pick).length / group.length;
    const durations = group.map((row) => row.duration_ms).sort((a, b) => a - b);
    return {
      key,
      n: group.length,
      evidence_rate: rate((row) => row.evidence),
      blocked_rate: rate((row) => row.status === 'BLOCKED'),
      misroute_rate: rate((row) => row.misroute),
      p50_ms: percentile(durations, 0.5),
      p95_ms: percentile(durations, 0.95),
      tokens: group.reduce((sum, row) => sum + row.input_tokens + row.output_tokens, 0),
    };
  });
}

function formatStats(rows) {
  if (!rows.length) return 'MAYA STATS: no agent runs recorded yet (' + metricsPath + ')';
  const pct = (value) => Math.round(value * 100) + '%';
  const lines = aggregate(rows).map((group) => [group.key.padEnd(28), String(group.n).padStart(3), pct(group.evidence_rate).padStart(5), pct(group.blocked_rate).padStart(5), pct(group.misroute_rate).padStart(5), String(group.p50_ms).padStart(9), String(group.p95_ms).padStart(9), String(group.tokens).padStart(10)].join(' '));
  return 'MAYA STATS (' + rows.length + ' runs, E=evidence B=blocked M=misroute)\n' + ['group'.padEnd(28), '  n', '    E', '    B', '    M', '   p50_ms', '   p95_ms', '    tokens'].join(' ') + '\n' + lines.join('\n');
}

function readMetrics() {
  try { return parseJsonLines(fs.readFileSync(metricsPath, 'utf8')); } catch (error) { return []; }
}

function startMarkPath(agentId) {
  return path.join(stateDir(), 'maya-starts', String(agentId).replace(/[^\w-]/g, '_'));
}

function takeStartMark(agentId) {
  if (!agentId) return NaN;
  try {
    const startedAtMs = Number(fs.readFileSync(startMarkPath(agentId), 'utf8'));
    fs.unlinkSync(startMarkPath(agentId));
    return startedAtMs;
  } catch (error) { return NaN; }
}

function onSubagentStop(payload) {
  try {
    const row = metricsRow(payload, fs.readFileSync(String(payload.agent_transcript_path), 'utf8'), takeStartMark(payload.agent_id));
    fs.mkdirSync(path.dirname(metricsPath), { recursive: true });
    fs.appendFileSync(metricsPath, JSON.stringify(row) + '\n');
  } catch (error) {
    process.stderr.write('maya-mode: ' + error.message + '\n');
  }
  return '';
}

function onSessionStart(payload) {
  const source = String(payload.source || 'startup');
  if (source === 'startup' || source === 'clear') writeLevel(defaultLevel());
  const level = readLevel();
  return level ? rulesFor(level) : '';
}

function onPrompt(payload) {
  const text = String(payload.prompt || payload.user_prompt || '').trim();
  if (STATS.test(text)) {
    const stats = formatStats(readMetrics());
    return { context: stats + '\n\n' + STATS_INSTRUCTION, userMessage: stats };
  }
  const command = text.match(COMMAND);
  if (command || DEACTIVATE.test(text)) {
    const wanted = command ? command[1].toLowerCase() : 'off';
    if (wanted === 'off') {
      clearLevel();
      const context = 'MAYA MODE OFF. Do the work yourself again; delegation is optional.';
      return { context, userMessage: context };
    }
    const level = wanted === 'on' ? defaultLevel() : wanted;
    writeLevel(level);
    return { context: 'MAYA MODE CHANGED — level: ' + level + '\n\n' + rulesFor(level), userMessage: 'Maya level: ' + level };
  }
  const level = readLevel();
  return { context: level ? REMINDER[level] : '' };
}

function deleteStaleStartMarks() {
  try {
    const startsDir = path.join(stateDir(), 'maya-starts');
    const cutoffMs = Date.now() - STALE_START_MARK_MS;
    for (const name of fs.readdirSync(startsDir)) {
      const markPath = path.join(startsDir, name);
      if (fs.statSync(markPath).mtimeMs < cutoffMs) fs.unlinkSync(markPath);
    }
  } catch (error) {}
}

function onSubagent(payload) {
  deleteStaleStartMarks();
  if (payload.agent_id) {
    try {
      fs.mkdirSync(path.dirname(startMarkPath(payload.agent_id)), { recursive: true });
      fs.writeFileSync(startMarkPath(payload.agent_id), String(Date.now()));
    } catch (error) {}
  }
  return readLevel() ? SUBAGENT_LINE : '';
}

function main() {
  const event = process.argv[2];
  const eventName = EVENT_NAMES[event];
  if (!eventName) {
    process.stderr.write('maya-mode: unknown event "' + event + '" (use session-start|prompt|subagent|subagent-stop)\n');
    return;
  }
  const payload = readPayload();
  if (isCursor && cursorRuleExists()) {
    emit(eventName, eventName === 'SessionStart' ? CURSOR_RULE_NOTICE : '');
    return;
  }
  const result = event === 'session-start' ? onSessionStart(payload)
    : event === 'prompt' ? onPrompt(payload)
      : event === 'subagent-stop' ? onSubagentStop(payload)
        : onSubagent(payload);
  const { context, userMessage } = typeof result === 'string' ? { context: result } : result;
  emit(eventName, context, userMessage);
}

if (require.main === module) {
  try { main(); } catch (error) {
    process.stderr.write('maya-mode: ' + (error && error.message) + '\n');
  }
  process.exitCode = 0;
}

module.exports = { LEVELS, REMINDER, SUBAGENT_LINE, normalizeLevel, defaultLevel, rulesFor, metricsRow, aggregate, formatStats };
