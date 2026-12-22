import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CELLS = 10;
const MINUTE = 60_000;
const GREEN = '\u001b[32m';
const DIM = '\u001b[2m';
const RED = '\u001b[31m';
const FRAMES = '◐◓◑◒';
const FRAME = 180;
const PLAIN = '\u001b[22;39m';

const read = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
};

const bar = ({ done, total, first }) => {
  const planned = first ?? total;
  const share = Math.round((Math.min(done, planned) / planned) * CELLS);
  const filled = done < total ? Math.min(share, CELLS - 1) : CELLS;
  const added = total - planned;
  const cells = `${GREEN}${'█'.repeat(filled)}${DIM}${'░'.repeat(CELLS - filled)}${PLAIN}`;
  return added > 0 ? `${cells} +${added} add,` : cells;
};

const minutes = (duration) => {
  const whole = Math.max(1, Math.round(duration / MINUTE));
  const hours = Math.floor(whole / 60);
  return hours ? `${hours} h ${whole % 60} min` : `${whole} min`;
};

const clock = (time) =>
  new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const range = (low, high, format) => {
  const from = format(low);
  const to = format(high);
  if (from === to) {
    return from;
  }
  const unit = to.slice(to.lastIndexOf(' '));
  const short = from.endsWith(unit) && !from.includes(' h ');
  return `${short ? from.slice(0, -unit.length) : from} to ${to}`;
};

const running = ({ workMs, workingSince, mark }) =>
  workMs + (workingSince ? Date.now() - workingSince : 0) - mark;

const left = (state) => {
  const { low, high, typical } = state;
  if (high === undefined || typical === undefined) {
    return { low, high };
  }
  const spent = Math.min(Math.max(0, running(state)), typical);
  const over = Math.max(0, running(state) - typical);
  return { low: Math.max(0, low - spent), high: high - spent + over };
};

const line = (state) => {
  const { done, total, waiting, failed = 0, working } = state;
  const { low, high } = left(state);
  if (done >= total) {
    return `${GREEN}✓${PLAIN}  ${done} of ${total} tasks done`;
  }
  const failures = `${RED}${failed} failed${PLAIN}`;
  if (done + failed >= total) {
    return `${RED}✗${PLAIN}  ${done} of ${total} tasks done · ${failures}`;
  }
  const spinner = working
    ? `${FRAMES[Math.floor(Date.now() / FRAME) % FRAMES.length]} `
    : '';
  const parts = [`${spinner}${bar(state)}  ${done} of ${total} tasks`];
  if (failed > 0) {
    parts.push(failures);
  }
  if (waiting > 0) {
    parts.push(`${waiting} waiting`);
  }
  if (!working && state.background?.length > 0) {
    parts.push('a background command is still running');
    return parts.join(' · ');
  }
  if (high === undefined) {
    return parts.join(' · ');
  }
  parts.push(`${range(low, high, minutes)} left`);
  if (working) {
    const now = Date.now();
    parts.push(`done by ${range(now + low, now + high, clock)}`);
  }
  return parts.join(' · ');
};

const linked = (text, path) =>
  `\u001b]8;;${pathToFileURL(path)}\u001b\\${text}\u001b]8;;\u001b\\`;

const input = read(0);
const folder = dirname(fileURLToPath(import.meta.url));
const session = join(folder, 'sessions', `${input?.session_id}`);
const state = read(`${session}.json`);

const whole = ({ done, total, sessions }) => {
  const counted =
    done > 0 ? `plan ${done} of ${total}` : `plan ${total} left`;
  return sessions ? `${counted}, about ${sessions} sessions left` : counted;
};

const idle = (state) =>
  state?.working && state.calls >= 1 && !state.note
    ? `${FRAMES[Math.floor(Date.now() / FRAME) % FRAMES.length]} ${DIM}working, no plan yet${PLAIN}`
    : null;

const rows = [
  state?.total > 0 ? linked(line(state), state.plan) : idle(state),
  state?.note?.total > 0 ? linked(whole(state.note), state.note.path) : null,
].filter(Boolean);

if (rows.length) {
  console.log(rows.join(' · '));
}
