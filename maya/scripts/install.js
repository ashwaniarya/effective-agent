#!/usr/bin/env node
'use strict';
// Installs Maya into Claude Code (settings.json hooks + skill symlink) and,
// with --cursor, into ~/.cursor/hooks.json. Only entries that run this
// checkout's hooks/maya-mode.js are added or removed; every other hook stays.
//
//   node scripts/install.js [--cursor]
//   node scripts/install.js --uninstall [--cursor]
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MAYA_HOOK = /[\\/]hooks[\\/]maya-mode\.js(?=["'\s]|$)/;
const SKILL_NAME = 'like-maya-the-boss';

function claudeDir() {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

function settingsPath() { return path.join(claudeDir(), 'settings.json'); }
function skillLinkPath() { return path.join(claudeDir(), 'skills', SKILL_NAME); }
function cursorHooksPath() { return path.join(os.homedir(), '.cursor', 'hooks.json'); }

function safeRoot() {
  const root = ROOT.replace(/\\/g, '/');
  if (/["$`\\]/.test(root)) {
    throw new Error('checkout path contains shell metacharacters (' + ROOT + '); move it or edit the hook files by hand');
  }
  return root;
}

// Missing file → {}. Malformed JSON throws so the caller never overwrites it.
function readConfig(file) {
  let config = {};
  try {
    config = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error(file + ' must contain a JSON object; nothing was changed');
  }
  if (config.hooks === undefined) config.hooks = {};
  if (!config.hooks || typeof config.hooks !== 'object' || Array.isArray(config.hooks)) {
    throw new Error(file + ': hooks must be an object; nothing was changed');
  }
  for (const [event, entries] of Object.entries(config.hooks)) {
    if (!Array.isArray(entries)) throw new Error(file + ': hooks.' + event + ' must be an array; nothing was changed');
  }
  return config;
}

function writeConfig(file, config) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
}

function isMayaCommand(entry) {
  return Boolean(entry && typeof entry.command === 'string' && MAYA_HOOK.test(entry.command));
}

// Claude groups: [{matcher?, hooks:[{command}]}]. Cursor entries: [{command}].
function stripMaya(config) {
  for (const [event, entries] of Object.entries(config.hooks)) {
    const kept = entries.filter((entry) => {
      if (Array.isArray(entry && entry.hooks)) {
        entry.hooks = entry.hooks.filter((hook) => !isMayaCommand(hook));
        return entry.hooks.length > 0;
      }
      return !isMayaCommand(entry);
    });
    if (kept.length) config.hooks[event] = kept;
    else delete config.hooks[event];
  }
}

function templateHooks(file, placeholder) {
  const root = safeRoot();
  const template = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', file), 'utf8'));
  const text = JSON.stringify(template.hooks).split(placeholder).join(root);
  return JSON.parse(text);
}

function mergeHooks(file, hooks, defaults) {
  const config = Object.assign(readConfig(file), defaults, readConfig(file));
  stripMaya(config);
  for (const [event, entries] of Object.entries(hooks)) {
    config.hooks[event] = [...(config.hooks[event] || []), ...entries];
  }
  writeConfig(file, config);
  return file;
}

// Returns the file it changed, or null when nothing of Maya's was in it.
function removeHooks(file) {
  if (!fs.existsSync(file)) return null;
  const config = readConfig(file);
  const before = JSON.stringify(config);
  stripMaya(config);
  if (JSON.stringify(config) === before) return null;
  const otherKeys = Object.keys(config).filter((key) => key !== 'version' && key !== 'hooks');
  if (Object.keys(config.hooks).length === 0 && otherKeys.length === 0) fs.unlinkSync(file);
  else writeConfig(file, config);
  return file;
}

function linkSkill() {
  const link = skillLinkPath();
  const target = path.join(ROOT, 'skills', SKILL_NAME);
  let existing = null;
  try { existing = fs.readlinkSync(link); } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'EINVAL') throw error;
    if (error.code === 'EINVAL') throw new Error(link + ' exists and is not a symlink; remove it first');
  }
  if (existing === target) return link;
  if (existing !== null) fs.unlinkSync(link);
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.symlinkSync(target, link);
  return link;
}

function unlinkSkill() {
  const link = skillLinkPath();
  try {
    if (fs.readlinkSync(link) !== path.join(ROOT, 'skills', SKILL_NAME)) return null;
  } catch (error) {
    return null;
  }
  fs.unlinkSync(link);
  return link;
}

function install({ cursor }) {
  const done = [];
  done.push('hooks  ' + mergeHooks(settingsPath(), templateHooks('claude-codex-hooks.json', '${CLAUDE_PLUGIN_ROOT}'), {}));
  done.push('skill  ' + linkSkill());
  if (cursor) done.push('cursor ' + mergeHooks(cursorHooksPath(), templateHooks('cursor-hooks.json', 'MAYA_DIR'), { version: 1 }));
  return done;
}

function uninstall({ cursor }) {
  const done = [];
  const settings = removeHooks(settingsPath());
  if (settings) done.push('hooks  ' + settings);
  const skill = unlinkSkill();
  if (skill) done.push('skill  ' + skill);
  if (cursor) {
    const cursorFile = removeHooks(cursorHooksPath());
    if (cursorFile) done.push('cursor ' + cursorFile);
  }
  return done;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const options = { cursor: args.includes('--cursor') };
  try {
    if (args.includes('--uninstall')) {
      const done = uninstall(options);
      console.log(done.length ? 'Removed Maya from:\n  ' + done.join('\n  ') : 'Maya was not installed');
    } else {
      console.log('Installed Maya:\n  ' + install(options).join('\n  '));
      console.log('Start a new session: it opens with MAYA MODE ACTIVE — level: full. Switch with /maya lite|full|ultra|off.');
    }
  } catch (error) {
    console.error(error instanceof SyntaxError ? 'config is not valid JSON; nothing was changed (' + error.message + ')' : error.message);
    process.exit(1);
  }
}

module.exports = { install, uninstall, stripMaya, settingsPath, skillLinkPath, cursorHooksPath };
