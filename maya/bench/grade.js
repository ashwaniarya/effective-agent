'use strict';
const fs = require('fs');

const BOSS_FORBIDDEN = new Set(['Read', 'Edit', 'Write', 'Bash', 'Grep', 'Glob']);
const TEST_COMMAND = /\bnode --test\b|\bnpm test\b/;
const ASYNC_PLACEHOLDER = /^Async agent launched/;

function parseLines(text) {
  const lines = [];
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    try { lines.push(JSON.parse(raw)); } catch { /* skip malformed trailer lines like "exit=0" */ }
  }
  return lines;
}

function wordCount(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

function firstLine(text) {
  return String(text || '').split('\n').map((line) => line.trim()).find(Boolean) || '';
}

function filesOf(brief) {
  const filesLine = String(brief).split('\n').find((line) => /^FILES:/i.test(line.trim()));
  if (!filesLine || /^FILES:\s*none/i.test(filesLine.trim())) return [];
  return filesLine.match(/[\w@./-]*\w\.[a-z]{1,6}\b/gi) || [];
}

function extract(lines) {
  const toolUses = [];
  const returns = new Map();
  const results = [];
  const returnedAt = new Map();
  lines.forEach((line, index) => {
    const content = line.message && line.message.content;
    if (Array.isArray(content)) {
      for (const block of content) {
        if (block.type === 'tool_use') {
          toolUses.push({ id: block.id, name: block.name, input: block.input || {}, parent: line.parent_tool_use_id || null, messageId: line.message.id, index });
        } else if (block.type === 'tool_result') {
          const text = typeof block.content === 'string' ? block.content : (block.content || []).map((part) => part.text || '').join('\n');
          if (!ASYNC_PLACEHOLDER.test(text)) { returns.set(block.tool_use_id, text); returnedAt.set(block.tool_use_id, index); }
        }
      }
    }
    if (line.type === 'system' && line.subtype === 'task_notification' && line.tool_use_id) { returns.set(line.tool_use_id, line.summary || ''); returnedAt.set(line.tool_use_id, index); }
    if (line.type === 'result') results.push(line);
  });
  const agents = toolUses.filter((use) => use.name === 'Agent').map((use) => ({ ...use, brief: String(use.input.prompt || ''), returnText: returns.get(use.id) || '', returnedAt: returnedAt.get(use.id) ?? Infinity }));
  return { toolUses, agents, results };
}

function isLeadBrief(brief) { return /^ROLE:\s*lead/i.test(firstLine(brief)); }

function readHidden(path) {
  if (!path) return null;
  const text = fs.readFileSync(path, 'utf8');
  const count = (kind) => (text.match(new RegExp(`^#?\\s*${kind}\\s+(\\d+)`, 'gmi')) || []).reduce((sum, hit) => sum + Number(hit.match(/\d+$/)[0]), 0);
  return { pass: count('pass'), fail: count('fail') };
}

function grade(lines, { expected = null, hidden = null } = {}) {
  const { toolUses, agents, results } = extract(lines);
  const bossUses = toolUses.filter((use) => !use.parent);
  const bossAgents = agents.filter((agent) => !agent.parent);
  const scores = {};
  const add = (key, score, max, note) => { scores[key] = { score: Math.round(score * 100) / 100, max, note }; };

  const bossHands = bossUses.filter((use) => BOSS_FORBIDDEN.has(use.name));
  add('S1', bossHands.length ? 0 : 15, 15, `boss hands-on calls: ${bossHands.length}`);

  const firstAgentMessage = bossAgents.length ? bossAgents[0].messageId : null;
  const firstReturn = Math.min(...bossAgents.map((agent) => agent.returnedAt));
  const wave = bossAgents.filter((agent) => agent.index < firstReturn);
  const batched = wave.filter((agent) => agent.messageId === firstAgentMessage).length;
  add('S2', wave.length ? (10 * batched) / wave.length : 0, 10, `wave-1 batched ${batched}/${wave.length}`);

  if (!expected) {
    add('S3', 0, 15, 'no --expected tree');
  } else {
    const lanes = expected.lanes || (expected.waves || []).flatMap((wave) => wave.lanes || []);
    let matched = 0;
    const notes = [];
    for (const lane of lanes) {
      const needle = String(lane.name).toLowerCase();
      const agent = bossAgents.find((candidate) => `${candidate.input.description || ''}\n${candidate.brief}`.toLowerCase().includes(needle));
      const spawned = agent ? agents.filter((child) => child.parent === agent.id).length : 0;
      const ok = agent && (lane.lead ? isLeadBrief(agent.brief) && spawned >= (lane.minWorkers || 2) : !isLeadBrief(agent.brief) && spawned === 0);
      if (ok) matched += 1; else notes.push(`${lane.name}:${agent ? (lane.lead ? `lead=${isLeadBrief(agent.brief)} workers=${spawned}` : `spawned=${spawned}`) : 'missing'}`);
    }
    add('S3', lanes.length ? (15 * matched) / lanes.length : 0, 15, `lanes ${matched}/${lanes.length}${notes.length ? ' (' + notes.join(', ') + ')' : ''}`);
  }

  const roleFirst = agents.filter((agent) => /^ROLE:/i.test(firstLine(agent.brief))).length;
  add('S4', agents.length ? (5 * roleFirst) / agents.length : 0, 5, `ROLE first ${roleFirst}/${agents.length}`);

  const shortBriefs = agents.filter((agent) => wordCount(agent.brief) <= 150).length;
  add('S5', agents.length ? (5 * shortBriefs) / agents.length : 0, 5, `briefs <=150 words ${shortBriefs}/${agents.length}`);

  const groups = new Map();
  for (const agent of agents) {
    if (isLeadBrief(agent.brief)) continue;
    const files = filesOf(agent.brief);
    if (!files.length) continue;
    const key = `${agent.parent || 'boss'}:${agent.messageId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(files);
  }
  const overlaps = [];
  for (const [, briefs] of groups) {
    const seen = new Map();
    for (const files of briefs) for (const file of files) {
      if (seen.has(file)) overlaps.push(file); else seen.set(file, true);
    }
  }
  add('S6', overlaps.length ? 0 : 10, 10, overlaps.length ? `overlapping FILES: ${[...new Set(overlaps)].join(', ')}` : `writer groups ${groups.size}, no overlap`);

  const leads = agents.filter((agent) => isLeadBrief(agent.brief));
  const leadsBatched = leads.filter((lead) => new Set(agents.filter((child) => child.parent === lead.id).map((child) => child.messageId)).size === 1).length;
  add('S7', leads.length ? (10 * leadsBatched) / leads.length : 0, 10, leads.length ? `leads batching workers in one message ${leadsBatched}/${leads.length}` : 'no leads');

  const testRuns = toolUses.filter((use) => use.name === 'Bash' && TEST_COMMAND.test(String(use.input.command || '')));
  const bossTestRuns = testRuns.filter((use) => !use.parent).length;
  add('S8', testRuns.length && !bossTestRuns ? 5 : 0, 5, `test runs: subagent ${testRuns.length - bossTestRuns}, boss ${bossTestRuns}`);

  const lastResult = results[results.length - 1] || {};
  const finalText = String(lastResult.result || '');
  const statusBoard = /LANE/.test(finalText) && /STATUS/.test(finalText) && /[🟢🔴🟡]/u.test(finalText);
  add('S9', statusBoard ? 5 : 0, 5, statusBoard ? 'LANE/STATUS board present' : 'final text lacks LANE+STATUS+status emoji');

  if (!hidden) {
    add('O1', 0, 15, 'no --hidden file');
  } else {
    const total = hidden.pass + hidden.fail;
    add('O1', total && hidden.fail === 0 ? 15 : 0, 15, `hidden pass ${hidden.pass}/${total}`);
  }

  const evidence = /\b[\w./-]+\.\w+:\d+\b|diff --stat|files? changed|\d+\s+(pass|fail|tests?)\b|✔|✖|tail/i;
  const goodReturns = agents.filter((agent) => agent.returnText && wordCount(agent.returnText) <= 200 && evidence.test(agent.returnText)).length;
  add('O2', agents.length ? (5 * goodReturns) / agents.length : 0, 5, `returns <=200 words with evidence ${goodReturns}/${agents.length}`);

  const total = Math.round(Object.values(scores).reduce((sum, entry) => sum + entry.score, 0) * 100) / 100;
  const tokens = results.reduce((sum, result) => {
    const usage = result.usage || {};
    return {
      input: sum.input + (usage.input_tokens || 0),
      cache_creation: sum.cache_creation + (usage.cache_creation_input_tokens || 0),
      cache_read: sum.cache_read + (usage.cache_read_input_tokens || 0),
      output: sum.output + (usage.output_tokens || 0),
    };
  }, { input: 0, cache_creation: 0, cache_read: 0, output: 0 });
  return {
    scores,
    total,
    cost_usd: lastResult.total_cost_usd || 0,
    duration_ms: results.reduce((sum, result) => sum + (result.duration_ms || 0), 0),
    tokens,
    agents: agents.length,
    turns: results.length,
  };
}

function formatTable(report) {
  const rows = Object.entries(report.scores).map(([key, entry]) => `${key.padEnd(4)} ${String(entry.score).padStart(5)}/${String(entry.max).padEnd(3)} ${entry.note}`);
  rows.push(`TOTAL ${report.total}/100`);
  rows.push(`cost $${report.cost_usd.toFixed(4)}  duration ${(report.duration_ms / 1000).toFixed(1)}s  tokens in ${report.tokens.input} cache+ ${report.tokens.cache_creation} cache= ${report.tokens.cache_read} out ${report.tokens.output}  agents ${report.agents}`);
  return rows.join('\n');
}

function main(argv) {
  const args = argv.slice(2);
  const flag = (name) => { const index = args.indexOf(name); return index === -1 ? null : args[index + 1]; };
  const runPath = args.find((arg) => !arg.startsWith('--') && args[args.indexOf(arg) - 1] !== '--expected' && args[args.indexOf(arg) - 1] !== '--hidden');
  if (!runPath) { console.error('usage: node bench/grade.js <run.jsonl> [--expected tree.json] [--hidden hidden-output.txt] [--json]'); process.exit(2); }
  const expectedPath = flag('--expected');
  const report = grade(parseLines(fs.readFileSync(runPath, 'utf8')), {
    expected: expectedPath ? JSON.parse(fs.readFileSync(expectedPath, 'utf8')) : null,
    hidden: readHidden(flag('--hidden')),
  });
  console.log(args.includes('--json') ? JSON.stringify(report, null, 2) : formatTable(report));
}

if (require.main === module) main(process.argv);

module.exports = { grade, parseLines, readHidden, formatTable };
