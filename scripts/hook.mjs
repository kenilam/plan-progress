import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boxes, count, steps, usable } from './count.mjs';
import { estimate } from './estimate.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const data = process.env.CLAUDE_PLUGIN_DATA;
const event = JSON.parse(readFileSync(0, 'utf8'));
const sessions = join(data, 'sessions');
const paths = {
  state: join(sessions, `${event.session_id}.json`),
  list: join(sessions, `${event.session_id}.md`),
  history: join(data, 'history.json'),
  plans: join(data, 'plans.json'),
  accuracy: join(data, 'accuracy.jsonl'),
};

const read = (path, fallback) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
};

const lines = (path) => {
  try {
    return readFileSync(path, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
};

const write = (path, value) => writeFileSync(path, JSON.stringify(value));

const worked = (state, now) =>
  state.workMs + (state.workingSince ? now - state.workingSince : 0);

const timed = (state, tasks, now) => {
  const work = worked(state, now);
  if (state.mark === null) {
    return tasks.total > 0 ? { ...state, mark: work } : state;
  }
  const finished = tasks.done - state.done;
  if (finished <= 0) {
    return state;
  }
  const each = (work - state.mark) / finished;
  return {
    ...state,
    mark: work,
    durations: [...state.durations, each],
  };
};

const counted = (state, tasks, now) => {
  const next = { ...timed(state, tasks, now), ...tasks };
  const history = read(paths.history, {});
  const finished =
    next.total > 0 && next.done + (next.failed ?? 0) === next.total;
  if (finished) {
    history[event.session_id] = {
      first: next.first ?? next.total,
      final: next.total,
    };
    write(paths.history, history);
  }
  const record = lines(paths.accuracy);
  const { low, high, typical, computed } =
    estimate({ ...next, history, record }) ?? {};
  const work = worked(state, now);
  const earlier = state.predictions ?? [];
  const moved = tasks.done !== state.done || tasks.total !== state.total;
  const predictions =
    moved && high !== undefined
      ? [
          ...earlier,
          { at: work, done: next.done, total: next.total, low, high, computed },
        ]
      : earlier;
  if (finished && predictions.length > 0) {
    const scored = predictions.map((prediction) => ({
      ...prediction,
      actual: work - prediction.at,
    }));
    appendFileSync(
      paths.accuracy,
      `${JSON.stringify({ session: event.session_id, predictions: scored })}\n`,
    );
  }
  return {
    ...next,
    low,
    high,
    typical,
    predictions: finished ? [] : predictions,
  };
};

const fromTasks = (state, now) => {
  const call = {
    id: event.tool_use_id,
    name: event.tool_name,
    input: event.tool_input,
    response: event.tool_response,
  };
  const seen = usable(call) ? [...state.seen, call] : state.seen;
  const { ahead, items, ...tasks } = count({
    transcript: event.transcript_path,
    seen,
  });
  const lines = items.map(
    ({ done, subject }) => `- [${done ? 'x' : ' '}] ${subject}`,
  );
  writeFileSync(paths.list, `${lines.join('\n')}\n`);
  return {
    ...counted(state, tasks, now),
    seen: ahead,
    source: 'tasks',
    plan: paths.list,
  };
};

const fromFile = (state, now) => {
  if (state.source === 'tasks') {
    return state;
  }
  const { total, done, waiting, failed } = boxes(state.plan);
  const from =
    done === 0 && state.done > 0
      ? { ...state, done: 0, total: 0, first: null, mark: null, durations: [], predictions: [] }
      : state;
  const first = from.first ?? (done > 0 ? from.total || total : null);
  return counted(from, { total, done, waiting, failed, first }, now);
};

const MARKER = /^<!-- plan-progress -->\s*$/m;
const ENOUGH_SESSIONS = 2;

const marked = (path) => {
  try {
    return MARKER.test(readFileSync(path, 'utf8'));
  } catch {
    return false;
  }
};

const tied = (state, path) => {
  if (state.note || path === state.plan || !path?.endsWith('.md')) {
    return state;
  }
  return marked(path)
    ? { ...state, note: { path, start: open(steps(path, MARKER)) } }
    : state;
};

const open = ({ total, done }) => total - done;

const middle = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];

const noted = (state) => {
  if (!state.note) {
    return state;
  }
  const { path, start } = state.note;
  const { total, done } = steps(path, MARKER);
  const plans = read(paths.plans, {});
  const { [event.session_id]: current, ...earlier } = plans[path] ?? {};
  plans[path] = { ...earlier, [event.session_id]: start - (total - done) };
  write(paths.plans, plans);
  const paces = Object.values(earlier).filter((ticked) => ticked > 0);
  const sessions =
    paces.length < ENOUGH_SESSIONS
      ? undefined
      : Math.ceil((total - done) / middle(paces));
  return { ...state, note: { path, start, total, done, sessions } };
};

const touched = (state, now) => {
  const path = event.tool_input?.file_path;
  const next = noted(tied(state, path));
  if (path !== next.plan) {
    return next;
  }
  const ignore = join(dirname(next.plan), '.gitignore');
  if (!existsSync(ignore)) {
    writeFileSync(ignore, '*\n');
  }
  return fromFile(next, now);
};

const TOOLS = {
  TaskCreate: fromTasks,
  TaskUpdate: fromTasks,
  TodoWrite: fromTasks,
  Read: touched,
  Write: touched,
  Edit: touched,
  MultiEdit: touched,
  Bash: (state) =>
    event.tool_response?.backgroundTaskId
      ? {
          ...state,
          background: [
            ...(state.background ?? []),
            event.tool_response.backgroundTaskId,
          ],
        }
      : state,
};

const UNPLANNED_CALLS = 4;
const KEPT = 30 * 24 * 60 * 60 * 1000;

const sweep = (now) => {
  for (const name of readdirSync(sessions)) {
    const path = join(sessions, name);
    if (now - statSync(path).mtimeMs > KEPT) {
      rmSync(path);
    }
  }
};

const allow = (state) => {
  if (event.tool_input?.file_path === state.plan) {
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'allow',
          permissionDecisionReason: "plan-progress: this session's plan file",
        },
      }),
    );
  }
  return state;
};

const load = (state, now) => {
  sweep(now);
  copyFileSync(
    join(root, 'scripts', 'statusline.mjs'),
    join(data, 'statusline.mjs'),
  );
  const skill = readFileSync(
    join(root, 'skills', 'plan-progress', 'SKILL.md'),
    'utf8',
  );
  console.log(skill.replace(/^---\n[\s\S]*?\n---\n/, '').trim());
  const plan =
    state.plan ?? join(event.cwd, '.plan-progress', `${event.session_id}.md`);
  console.log(`\nThis session's plan file: ${plan}`);
  return { ...state, plan };
};

const running = (ids) => {
  if (ids.length === 0) {
    return ids;
  }
  const transcript = readFileSync(event.transcript_path, 'utf8');
  return ids.filter((id) => !transcript.includes(`<task-id>${id}</task-id>`));
};

const stop = (state, now) => ({
  ...noted(fromFile(state, now)),
  background: running(state.background ?? []),
  workMs: worked(state, now),
  workingSince: null,
});

const EVENTS = {
  SessionStart: load,
  UserPromptSubmit: (state, now) => ({ ...state, workingSince: now, calls: 0 }),
  Stop: stop,
  StopFailure: stop,
  Interrupt: stop,
  PreToolUse: allow,
  PostToolUse: (state, now) => TOOLS[event.tool_name](state, now),
};

mkdirSync(sessions, { recursive: true });

const state = read(paths.state, {
  done: 0,
  total: 0,
  first: null,
  workMs: 0,
  workingSince: null,
  mark: null,
  durations: [],
  seen: [],
});
const now = Date.now();
const woken =
  event.tool_name && state.workingSince === null
    ? { ...state, workingSince: now }
    : state;
const next = EVENTS[event.hook_event_name](woken, now);

const together = state.total > 0 ? next.done - state.done : 0;
const reminds =
  event.hook_event_name === 'PostToolUse' && together > 1 && !state.reminded;

const calls =
  event.hook_event_name === 'PostToolUse' ? (next.calls ?? 0) + 1 : next.calls;
const unplanned =
  event.hook_event_name === 'PostToolUse' &&
  next.total === 0 &&
  !next.note &&
  calls === UNPLANNED_CALLS;

write(paths.state, {
  ...next,
  calls,
  working: next.workingSince !== null,
  reminded: state.reminded || reminds,
});

if (unplanned) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PostToolUse',
        additionalContext: `plan-progress: this turn has made ${calls} tool calls with no plan, so the user's status line shows nothing. If more than one step is left, write the plan now, with a (waiting) step for anything you only wait on.`,
      },
    }),
  );
}

if (reminds) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PostToolUse',
        additionalContext: `plan-progress: ${together} steps were marked done at once, so their times can't be told apart. From here, mark each step done right after it is finished, before starting the next.`,
      },
    }),
  );
}
