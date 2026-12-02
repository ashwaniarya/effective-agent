function parseFlags(argv) {
  const flags = {};
  for (const arg of argv) {
    if (arg.startsWith('--')) {
      const [key, value = true] = arg.slice(2).split('=');
      flags[key] = value;
    }
  }
  return flags;
}

function positionals(argv) {
  const out = [];
  for (const arg of argv) if (!arg.startsWith('--')) out.push(arg);
  return out;
}

module.exports = { parseFlags, positionals };
