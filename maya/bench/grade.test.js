'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { grade, parseLines } = require('./grade');

const flatRun = parseLines(fs.readFileSync(path.join(__dirname, 'testdata', 'flat-run.jsonl'), 'utf8'));
const leadTree = { lanes: [{ name: 'add', lead: true, minWorkers: 2 }, { name: 'greet', lead: true, minWorkers: 2 }, { name: 'clamp', lead: true, minWorkers: 2 }] };

let nextId = 0;
const id = (prefix) => `${prefix}_${++nextId}`;
const toolUse = (messageId, parent, name, input, useId = id('toolu')) => ({
  type: 'assistant', parent_tool_use_id: parent,
  message: { id: messageId, content: [{ type: 'tool_use', id: useId, name, input }] },
});
const toolResult = (parent, useId, text) => ({ type: 'user', parent_tool_use_id: parent, message: { id: id('msg'), content: [{ type: 'tool_result', tool_use_id: useId, content: text }] } });
const evidenceReturn = 'STATUS: DONE · files add.js:3 · evidence: node --test tail: ✔ 4 pass 0 fail';

function laneLines(laneName, leadUseId) {
  const leadMessage = id('msg');
  const workerA = id('toolu');
  const workerB = id('toolu');
  const lines = [
    toolUse(leadMessage, leadUseId, 'Agent', { description: `${laneName} worker a`, prompt: `ROLE: worker\nGOAL: validate ${laneName}.js\nFILES: ${laneName}.js\nRETURN: status, evidence` }, workerA),
    toolUse(leadMessage, leadUseId, 'Agent', { description: `${laneName} worker b`, prompt: `ROLE: worker\nGOAL: test ${laneName}.js\nFILES: ${laneName}.test.js\nRETURN: status, evidence` }, workerB),
    toolUse(id('msg'), workerB, 'Bash', { command: `node --test ${laneName}.test.js 2>&1 | tail -n 20` }),
    toolResult(leadUseId, workerA, evidenceReturn),
    toolResult(leadUseId, workerB, evidenceReturn),
  ];
  return lines;
}

function idealTranscript() {
  const bossMessage = id('msg');
  const lanes = ['add', 'greet', 'clamp'];
  const leadIds = lanes.map(() => id('toolu'));
  const lines = lanes.map((lane, position) => toolUse(bossMessage, null, 'Agent', {
    description: `${lane} lane lead`,
    prompt: `ROLE: lead\nGOAL: validate ${lane}.js with tests\nFILES: ${lane}.js, ${lane}.test.js\nRETURN: status, evidence`,
  }, leadIds[position]));
  lanes.forEach((lane, position) => lines.push(...laneLines(lane, leadIds[position])));
  leadIds.forEach((leadId) => lines.push(toolResult(null, leadId, evidenceReturn)));
  lines.push({ type: 'result', subtype: 'success', result: 'LANE STATUS\nadd 🟢 4/4\ngreet 🟢 4/4\nclamp 🟢 4/4', total_cost_usd: 1.25, duration_ms: 1000, usage: { input_tokens: 10, output_tokens: 20 } });
  return lines;
}

test('flat run: boss stayed hands-off, tree without leads fails S3, total lands 40-60', () => {
  const report = grade(flatRun, { expected: leadTree });
  assert.strictEqual(report.scores.S1.score, 15);
  assert.strictEqual(report.scores.S3.score, 0);
  assert.strictEqual(report.scores.S2.score, 10);
  assert.strictEqual(report.scores.O1.score, 0);
  assert.ok(report.total >= 40 && report.total <= 60, `total ${report.total}`);
  assert.ok(report.cost_usd > 0 && report.duration_ms > 0 && report.tokens.output > 0);
});

test('ideal transcript scores 100 with a clean hidden suite', () => {
  const report = grade(idealTranscript(), { expected: leadTree, hidden: { pass: 6, fail: 0 } });
  const failing = Object.entries(report.scores).filter(([, entry]) => entry.score !== entry.max);
  assert.deepStrictEqual(failing, [], JSON.stringify(report.scores));
  assert.strictEqual(report.total, 100);
});

test('hidden suite gate: any failure or missing --hidden gives O1 zero', () => {
  assert.strictEqual(grade(idealTranscript(), { expected: leadTree }).scores.O1.score, 0);
  assert.strictEqual(grade(idealTranscript(), { expected: leadTree, hidden: { pass: 5, fail: 1 } }).scores.O1.score, 0);
});

test('boss hands-on tool call and overlapping FILES are penalised', () => {
  const lines = idealTranscript();
  lines.unshift(toolUse(id('msg'), null, 'Read', { file_path: 'add.js' }));
  const sameMessage = id('msg');
  lines.push(
    toolUse(sameMessage, null, 'Agent', { description: 'dup a', prompt: 'ROLE: worker\nFILES: shared.js' }),
    toolUse(sameMessage, null, 'Agent', { description: 'dup b', prompt: 'ROLE: worker\nFILES: shared.js, other.js' }),
  );
  const report = grade(lines, { expected: leadTree });
  assert.strictEqual(report.scores.S1.score, 0);
  assert.strictEqual(report.scores.S6.score, 0);
  assert.match(report.scores.S6.note, /shared\.js/);
});
