import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const data = process.argv[2] ?? process.env.CLAUDE_PLUGIN_DATA;
if (!data) {
  console.error('plan-progress: no data folder given');
  process.exit(1);
}

const config = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
const path = join(config, 'settings.json');
const program = join(data, 'statusline.mjs');
const ours = `[ -f "${program}" ] && printf '%s' "$input" | node "${program}"`;

const read = () => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return {};
    }
    throw error;
  }
};

const settings = read();
const theirs = settings.statusLine?.command;

if (theirs?.includes(program)) {
  console.log('plan-progress: the status line already shows it');
  process.exit(0);
}

const lines = theirs
  ? ['input=$(cat)', `printf '%s' "$input" | (${theirs}\n)`, ours, 'true']
  : ['input=$(cat)', ours, 'true'];

settings.statusLine = {
  ...settings.statusLine,
  type: 'command',
  command: lines.join('\n'),
};
writeFileSync(path, `${JSON.stringify(settings, null, 2)}\n`);

console.log(
  theirs
    ? 'plan-progress: added a row under your status line'
    : 'plan-progress: status line switched on',
);
