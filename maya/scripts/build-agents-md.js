#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const skillPath = path.join(root, 'skills', 'like-maya-the-boss', 'SKILL.md');
const agentsPath = path.join(root, 'AGENTS.md');
const cursorRulePath = path.join(root, '.cursor', 'rules', 'maya.mdc');

const CURSOR_FRONTMATTER = [
  '---',
  'description: Maya the Boss, delegation mode. Every task runs through boss → leads → workers; the main agent touches no file.',
  'globs:',
  'alwaysApply: true',
  '---',
  '',
  '',
].join('\n');

function stripFrontmatter(text) {
  return text.replace(/^---[\s\S]*?---\s*/, '');
}

function buildAgentsMd() {
  return stripFrontmatter(fs.readFileSync(skillPath, 'utf8'));
}

function buildCursorRule() {
  return CURSOR_FRONTMATTER + buildAgentsMd();
}

const outputs = [
  [agentsPath, buildAgentsMd],
  [cursorRulePath, buildCursorRule],
];

if (require.main === module) {
  const check = process.argv.includes('--check');
  let stale = false;
  for (const [target, build] of outputs) {
    const built = build();
    const current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
    if (check) {
      if (current !== built) { stale = true; console.error(path.relative(root, target) + ' is out of date'); }
    } else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, built);
      console.log('wrote ' + path.relative(root, target));
    }
  }
  if (stale) { console.error('Run: node scripts/build-agents-md.js'); process.exit(1); }
  if (check) console.log('built files up to date');
}

module.exports = { buildAgentsMd, buildCursorRule, stripFrontmatter, skillPath, agentsPath, cursorRulePath };
