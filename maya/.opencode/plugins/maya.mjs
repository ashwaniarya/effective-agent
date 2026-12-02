// OpenCode V1 plugin (tested on opencode 1.18.18 via `opencode run`).
// opencode.json: { "plugin": ["file:///abs/path/like-maya-the-boss/.opencode/plugins/maya.mjs"] }
// Must be the singular `plugin` key: the plural `plugins` loader only accepts {id, setup} modules and drops this one silently.
// Only the default export: the V1 loader treats every export as a plugin factory.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { normalizeLevel, defaultLevel, rulesFor } = require('../../hooks/maya-mode.js');

// State lives in the XDG state dir, not next to the config: OpenCode may reload on config-dir writes.
const statePath = path.join(
  process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'),
  'opencode',
  'maya-active',
);

// OpenCode has no session-start hook to seed the file: missing file = default level (on), "off" stored literally.
function readLevel() {
  try {
    const raw = fs.readFileSync(statePath, 'utf8').trim().toLowerCase();
    return raw === 'off' ? 'off' : (normalizeLevel(raw) || defaultLevel());
  } catch (error) {
    return defaultLevel();
  }
}

function persistLevel(args) {
  const wanted = String(args == null ? '' : args).trim().toLowerCase();
  const level = wanted === 'off' ? 'off'
    : (!wanted || wanted === 'on') ? defaultLevel()
      : normalizeLevel(wanted);
  if (!level) return readLevel();
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, level + '\n');
  return level;
}

// `opencode run` hands the prompt over wrapped in literal double quotes, hence the optional leading quote.
const SWITCH = /^\s*["'\u201c]?\s*\/?(?:maya|like-maya-the-boss)\s+(lite|full|ultra|off|on)\b/i;

function levelFromText(text) {
  const message = String(text == null ? '' : text);
  const match = message.match(SWITCH);
  if (match) return match[1].toLowerCase();
  if (/\bstop maya\b/i.test(message) || /\bnormal mode\b/i.test(message)) return 'off';
  return null;
}

const COMMAND = {
  name: 'maya',
  description: 'Maya the Boss: /maya lite|full|ultra|off',
  template: 'Maya mode is now $ARGUMENTS. Re-read the Maya rules in your system prompt and continue.',
};

export default async function MayaPlugin() {
  return {
    config: async (config) => {
      try {
        config.command = config.command || {};
        config.command[COMMAND.name] = { description: COMMAND.description, template: COMMAND.template };
      } catch (error) {}
    },

    'experimental.chat.system.transform': async (_input, output) => {
      try {
        const level = readLevel();
        if (level === 'off') return;
        output.system.push(rulesFor(level));
      } catch (error) {}
    },

    'command.execute.before': async (input) => {
      try {
        if (input && input.command === COMMAND.name) persistLevel(input.arguments);
      } catch (error) {}
    },

    'chat.message': async (_input, output) => {
      try {
        const texts = (output.parts || []).filter((part) => part.type === 'text').map((part) => part.text);
        const wanted = texts.map(levelFromText).find(Boolean);
        if (wanted) persistLevel(wanted);
      } catch (error) {}
    },
  };
}
