import { readFileSync } from 'node:fs';

const TOOLS = new Set(['TaskCreate', 'TaskUpdate', 'TodoWrite']);
const OPEN = new Set(['pending', 'in_progress']);
const STARTED = new Set(['in_progress', 'completed']);

const HANDLERS = {
  TodoWrite: (tasks, { input }) => {
    const todos = input?.todos ?? [];
    tasks.list.clear();
    todos.forEach(({ status, content }, index) =>
      tasks.list.set(String(index), { status, subject: content }),
    );
    if (todos.some((todo) => STARTED.has(todo.status))) {
      tasks.first ??= todos.length;
    }
  },
  TaskCreate: (tasks, { response }) => {
    const { id, subject } = response.task;
    if (!tasks.list.has(String(id))) {
      tasks.list.set(String(id), { status: 'pending', subject });
    }
  },
  TaskUpdate: (tasks, { input }) => {
    const id = String(input.taskId);
    if (!tasks.list.has(id)) {
      return;
    }
    if (input.subject) {
      tasks.list.set(id, { ...tasks.list.get(id), subject: input.subject });
    }
    if (!input.status) {
      return;
    }
    if (STARTED.has(input.status)) {
      tasks.first ??= tasks.list.size;
    }
    if (input.status === 'deleted') {
      tasks.list.delete(id);
      return;
    }
    tasks.list.set(id, { ...tasks.list.get(id), status: input.status });
  },
};

const parse = (line) => {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
};

const recorded = (path) => {
  const waiting = new Map();
  const calls = [];
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const entry = line.includes('"tool_') ? parse(line) : null;
    if (!entry || entry.isSidechain || !Array.isArray(entry.message?.content)) {
      continue;
    }
    for (const block of entry.message.content) {
      if (block.type === 'tool_use' && block.name === 'TaskCreate') {
        waiting.set(block.id, block);
        continue;
      }
      if (block.type === 'tool_use' && TOOLS.has(block.name)) {
        calls.push({ id: block.id, name: block.name, input: block.input });
        continue;
      }
      const call = waiting.get(block.tool_use_id);
      if (block.type === 'tool_result' && call && entry.toolUseResult?.task) {
        calls.push({
          id: call.id,
          name: call.name,
          input: call.input,
          response: entry.toolUseResult,
        });
      }
    }
  }
  return calls;
};

const safely = (read) => {
  try {
    return read();
  } catch {
    return [];
  }
};

const WAITING = /^\(waiting\)/i;
const FAILED = /^\(failed\)/i;

const marks = (text) => ({
  waiting: WAITING.test(text),
  failed: FAILED.test(text),
});

const tally = (items) => ({
  total: items.length,
  done: items.filter(({ done }) => done).length,
  waiting: items.filter(({ done, waiting }) => !done && waiting).length,
  failed: items.filter(({ done, failed }) => !done && failed).length,
});

const BOX = /^\s*[-*] \[([ xX])\] (.*)$/;
const ITEM = /^(?:\d+\.|[-*]) (.*)$/;
const DONE = /^(?:\*\*)?done\b/i;

const boxed = (lines) =>
  lines
    .map((line) => BOX.exec(line))
    .filter(Boolean)
    .map(([, mark, text]) => ({ done: mark !== ' ', ...marks(text) }));

export const boxes = (path) =>
  tally(boxed(safely(() => readFileSync(path, 'utf8').split('\n'))));

const listed = (lines, marker) => {
  const after = lines.slice(lines.findIndex((line) => marker.test(line)) + 1);
  const start = after.findIndex((line) => ITEM.test(line));
  const rest = start < 0 ? [] : after.slice(start);
  const end = rest.findIndex((line) => line.startsWith('#'));
  return (end < 0 ? rest : rest.slice(0, end))
    .map((line) => ITEM.exec(line))
    .filter(Boolean)
    .map(([, text]) => ({ done: DONE.test(text), ...marks(text) }));
};

export const steps = (path, marker) => {
  const lines = safely(() => readFileSync(path, 'utf8').split('\n'));
  const ticked = boxed(lines);
  return tally(ticked.length ? ticked : listed(lines, marker));
};

export const usable = ({ name, response }) =>
  TOOLS.has(name) && (name !== 'TaskCreate' || response?.task?.id !== undefined);

export const count = ({ transcript, seen }) => {
  const written = transcript ? safely(() => recorded(transcript)) : [];
  const ids = new Set(written.map(({ id }) => id));
  const ahead = seen.filter(({ id }) => !ids.has(id));
  const tasks = { list: new Map(), first: null };
  for (const call of [...written, ...ahead]) {
    HANDLERS[call.name](tasks, call);
  }
  const items = [...tasks.list.values()].map(({ status, subject }) => ({
    subject,
    done: !OPEN.has(status),
    ...marks(subject ?? ''),
  }));
  return { ...tally(items), first: tasks.first, items, ahead };
};
