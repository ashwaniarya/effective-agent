'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const INSTALL = path.join(__dirname, 'install.js');
const ROOT = path.resolve(__dirname, '..');

function run(home, ...args) {
  const result = spawnSync(process.execPath, [INSTALL, ...args], {
    env: { PATH: process.env.PATH, HOME: home },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  return result.stdout;
}

const CAVEMAN = {
  SessionStart: [{ hooks: [{ type: 'command', command: 'node "/x/hooks/caveman-activate.js"', timeout: 5 }] }],
  UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'node "/x/hooks/caveman-mode-tracker.js"', timeout: 5 }] }],
};

function commands(config) {
  return Object.entries(config.hooks).flatMap(([event, groups]) =>
    groups.flatMap((group) => group.hooks.map((hook) => event + ':' + hook.command)));
}

test('9. install merges into settings.json, is idempotent, uninstall leaves others', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'maya-install-'));
  const settings = path.join(home, '.claude', 'settings.json');
  fs.mkdirSync(path.dirname(settings), { recursive: true });
  fs.writeFileSync(settings, JSON.stringify({ model: 'opus', hooks: CAVEMAN }, null, 2));

  run(home);
  const once = JSON.parse(fs.readFileSync(settings, 'utf8'));
  assert.equal(once.model, 'opus');
  const cmds = commands(once);
  assert.ok(cmds.includes('SessionStart:node "/x/hooks/caveman-activate.js"'));
  assert.ok(cmds.some((c) => c === 'SessionStart:node "' + ROOT + '/hooks/maya-mode.js" session-start'));
  assert.ok(cmds.some((c) => c.startsWith('UserPromptSubmit:') && c.includes('maya-mode.js" prompt')));
  assert.ok(cmds.some((c) => c.startsWith('SubagentStart:') && c.includes('maya-mode.js" subagent')));
  assert.ok(cmds.some((c) => c.startsWith('SubagentStop:') && c.includes('maya-mode.js" subagent-stop')));
  assert.equal(once.hooks.SessionStart[0].hooks[0].command.includes('caveman'), true, 'existing hooks stay first');
  assert.equal(fs.readlinkSync(path.join(home, '.claude', 'skills', 'like-maya-the-boss')), path.join(ROOT, 'skills', 'like-maya-the-boss'));

  run(home);
  const twice = JSON.parse(fs.readFileSync(settings, 'utf8'));
  assert.deepEqual(commands(twice), cmds, 'second install adds no duplicates');

  const out = run(home, '--uninstall');
  assert.match(out, /Removed Maya/);
  const after = JSON.parse(fs.readFileSync(settings, 'utf8'));
  assert.deepEqual(after.hooks, CAVEMAN);
  assert.equal(after.model, 'opus');
  assert.equal(fs.existsSync(path.join(home, '.claude', 'skills', 'like-maya-the-boss')), false);
  assert.match(run(home, '--uninstall'), /not installed/);
});

test('9b. --cursor writes ~/.cursor/hooks.json and uninstall removes the file when only Maya lived there', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'maya-cursor-'));
  run(home, '--cursor');
  const file = path.join(home, '.cursor', 'hooks.json');
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(config.version, 1);
  assert.equal(config.hooks.sessionStart[0].command, 'node "' + ROOT + '/hooks/maya-mode.js" session-start');
  assert.equal(config.hooks.beforeSubmitPrompt[0].command, 'node "' + ROOT + '/hooks/maya-mode.js" prompt');
  run(home, '--cursor');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).hooks.sessionStart.length, 1);
  run(home, '--uninstall', '--cursor');
  assert.equal(fs.existsSync(file), false);
});

test('9c. malformed settings.json is left untouched', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'maya-bad-'));
  const settings = path.join(home, '.claude', 'settings.json');
  fs.mkdirSync(path.dirname(settings), { recursive: true });
  fs.writeFileSync(settings, '{ not json');
  const result = spawnSync(process.execPath, [INSTALL], { env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /not valid JSON/);
  assert.equal(fs.readFileSync(settings, 'utf8'), '{ not json');
});
