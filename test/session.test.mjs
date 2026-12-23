import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { estimate, stretch } from '../scripts/estimate.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const MINUTE = 60_000;

const session = () => {
  const data = mkdtempSync(join(tmpdir(), 'plan-progress-'));
  const transcript = join(data, 'transcript.jsonl');
  writeFileSync(transcript, '');
  const run = (script, input, args = []) =>
    execFileSync('node', [join(root, 'scripts', script), ...args], {
      input: JSON.stringify(input),
      env: { ...process.env, CLAUDE_PLUGIN_DATA: data, CLAUDE_CONFIG_DIR: data },
      encoding: 'utf8',
    });
  const hook = (name, fields = {}) =>
    run('hook.mjs', {
      session_id: 'one',
      transcript_path: transcript,
      cwd: data,
      hook_event_name: name,
      ...fields,
    });
  let calls = 0;
  const tool = (name, input, response, { written = true } = {}) => {
    const id = `call-${(calls += 1)}`;
    if (written) {
      appendFileSync(
        transcript,
        [
          { message: { content: [{ type: 'tool_use', id, name, input }] } },
          {
            message: { content: [{ type: 'tool_result', tool_use_id: id }] },
            toolUseResult: response,
          },
        ]
          .map((entry) => `${JSON.stringify(entry)}\n`)
          .join(''),
      );
    }
    return hook('PostToolUse', {
      tool_use_id: id,
      tool_name: name,
      tool_input: input,
      tool_response: response,
    });
  };
  return {
    data,
    hook,
    tool,
    create: (id, options) =>
      tool(
        'TaskCreate',
        { subject: `task ${id}` },
        { task: { id, subject: `task ${id}` } },
        options,
      ),
    update: (taskId, status, options) =>
      tool('TaskUpdate', { taskId, status }, { success: true }, options),
    list: join(data, 'sessions', 'one.md'),
    plan: join(data, '.plan-progress', 'one.md'),
    state: () => JSON.parse(readFileSync(join(data, 'sessions', 'one.json'))),
    line: () => run('statusline.mjs', { session_id: 'one' }).trim(),
    statusline: () =>
      execFileSync('node', [join(data, 'statusline.mjs')], {
        input: JSON.stringify({ session_id: 'one' }),
        encoding: 'utf8',
      })
        .replace(/\u001b\]8;;[^\u001b]*\u001b\\|\u001b\[[\d;]*m/g, '')
        .replace(/^[◐◓◑◒] /, '')
        .trim(),
    setup: () => run('setup.mjs', {}, [data]),
  };
};

test('counts tasks, a deleted one and ones added after the start', () => {
  const { hook, create, update, state, statusline } = session();
  hook('SessionStart', { source: 'startup' });
  assert.equal(statusline(), '');
  ['1', '2', '3', '4'].forEach((id) => create(id));
  update('1', 'in_progress');
  update('1', 'completed');
  update('4', 'deleted');
  create('5');
  create('6');
  assert.deepEqual(
    (({ done, total, first }) => ({ done, total, first }))(state()),
    { done: 1, total: 5, first: 4 },
  );
  assert.equal(statusline(), '███░░░░░░░ +1 add,  1 of 5 tasks');
});

test('the row links to a file that lists the tasks', () => {
  const { data, hook, create, update, list } = session();
  hook('SessionStart', { source: 'startup' });
  create('1');
  create('2');
  update('1', 'completed');
  assert.equal(readFileSync(list, 'utf8'), '- [x] task 1\n- [ ] task 2\n');
  const row = execFileSync('node', [join(data, 'statusline.mjs')], {
    input: JSON.stringify({ session_id: 'one' }),
    encoding: 'utf8',
  });
  assert.match(row, /file:\/\/\S*\/sessions\/one\.md/);
});

test('without task tools, the plan file is counted', () => {
  const { hook, tool, plan, state, statusline } = session();
  const printed = hook('SessionStart', { source: 'startup' });
  assert.ok(printed.includes(`This session's plan file: ${plan}`));
  mkdirSync(dirname(plan));
  const save = (text) => {
    writeFileSync(plan, text);
    return tool('Write', { file_path: plan }, {});
  };
  save('# Plan\n\n- [ ] a\n- [ ] b\n- [ ] c\n- [ ] d\n');
  assert.equal(statusline(), '░░░░░░░░░░  0 of 4 tasks');
  assert.equal(readFileSync(join(dirname(plan), '.gitignore'), 'utf8'), '*\n');
  save('- [x] a\n- [ ] b\n- [ ] c\n- [ ] d\n- [ ] e\n');
  assert.equal(statusline(), '███░░░░░░░ +1 add,  1 of 5 tasks');
  tool('Write', { file_path: '/elsewhere/notes.md' }, {});
  assert.equal(state().total, 5);
  writeFileSync(plan, '- [x] a\n- [x] b\n- [ ] c\n- [ ] d\n- [ ] e\n');
  hook('Stop');
  assert.equal(state().done, 2);
});

test('a marked note is counted as the plan across sessions', () => {
  const first = session();
  const note = join(first.data, 'handoff.md');
  const save = (ticked) =>
    writeFileSync(
      note,
      `# Plan\n\n<!-- plan-progress -->\n\n${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
        .map((step) => `- [${step < ticked ? 'x' : ' '}] step ${step}`)
        .join('\n')}\n`,
    );
  const work = (id, from, to) => {
    const hook = (name, fields = {}) =>
      execFileSync('node', [join(root, 'scripts', 'hook.mjs')], {
        input: JSON.stringify({
          session_id: id,
          cwd: first.data,
          hook_event_name: name,
          ...fields,
        }),
        env: { ...process.env, CLAUDE_PLUGIN_DATA: first.data },
        encoding: 'utf8',
      });
    save(from);
    hook('SessionStart', { source: 'startup' });
    hook('PostToolUse', { tool_name: 'Read', tool_input: { file_path: note } });
    save(to);
    hook('PostToolUse', { tool_name: 'Edit', tool_input: { file_path: note } });
    return execFileSync('node', [join(first.data, 'statusline.mjs')], {
      input: JSON.stringify({ session_id: id }),
      encoding: 'utf8',
    })
      .replace(/\u001b\]8;;[^\u001b]*\u001b\\/g, '')
      .trim();
  };
  assert.equal(work('a', 0, 2), 'plan 2 of 10');
  assert.equal(work('b', 2, 4), 'plan 4 of 10');
  assert.equal(work('c', 4, 5), 'plan 5 of 10, about 3 sessions left');
  first.hook('SessionStart', { source: 'startup' });
  first.tool('Read', { file_path: join(root, 'README.md') }, {});
  assert.equal(first.state().note, undefined);
});

test('edits of the plan file are allowed without a prompt, other files are not', () => {
  const { hook, plan } = session();
  hook('SessionStart', { source: 'startup' });
  const asked = (path) =>
    hook('PreToolUse', { tool_name: 'Write', tool_input: { file_path: path } });
  assert.equal(
    JSON.parse(asked(plan)).hookSpecificOutput.permissionDecision,
    'allow',
  );
  assert.equal(asked('/elsewhere/notes.md'), '');
});

test('counts calls the transcript has not written yet', () => {
  const { hook, create, update, state } = session();
  hook('SessionStart', { source: 'startup' });
  create('1');
  create('2', { written: false });
  update('1', 'completed', { written: false });
  assert.equal(state().total, 2);
  assert.equal(state().done, 1);
});

test('the bar is full only when every task is done', () => {
  const { hook, tool, plan, statusline } = session();
  hook('SessionStart', { source: 'startup' });
  mkdirSync(dirname(plan));
  const save = (text) => {
    writeFileSync(plan, text);
    tool('Write', { file_path: plan }, {});
  };
  save('- [ ] a\n- [ ] b\n');
  save('- [x] a\n- [ ] b\n');
  save('- [x] a\n- [x] b\n- [ ] c\n');
  assert.equal(statusline(), '█████████░ +1 add,  2 of 3 tasks');
  save('- [x] a\n- [x] b\n- [x] c\n');
  assert.equal(statusline(), '✓  3 of 3 tasks done');
});

test('a task that waits on someone else is counted but not timed', () => {
  const { hook, tool, plan, state, statusline } = session();
  hook('SessionStart', { source: 'startup' });
  mkdirSync(dirname(plan));
  writeFileSync(plan, '- [x] a\n- [ ] b\n- [ ] (waiting) the review\n');
  tool('Write', { file_path: plan }, {});
  assert.equal(state().waiting, 1);
  assert.equal(statusline(), '███░░░░░░░  1 of 3 tasks · 1 waiting');
  assert.equal(
    estimate({
      total: 3,
      done: 2,
      waiting: 1,
      first: 3,
      durations: [8, 10, 12].map((minutes) => minutes * MINUTE),
      history: {},
    }),
    null,
  );
});

test('a plan note without checkboxes is counted by its list', () => {
  const { data, hook, tool, statusline } = session();
  const note = join(data, 'remaining.md');
  const save = (items) =>
    writeFileSync(
      note,
      `# Left\n\nIntro.\n\n## In order\n\n<!-- plan-progress -->\n\n${items
        .map((item, index) => `${index + 1}. ${item}`)
        .join('\n')}\n\n## How to work\n\n- not a step\n`,
    );
  hook('SessionStart', { source: 'startup' });
  save(['**First.** text', 'Second', 'Third']);
  tool('Read', { file_path: note }, {});
  assert.equal(statusline(), 'plan 3 left');
  save(['Done 2026-12-22: first', 'Second', 'Third']);
  tool('Edit', { file_path: note }, {});
  assert.equal(statusline(), 'plan 1 of 3');
});

test('the first task of a plan is timed from when the plan is written', () => {
  const { hook, tool, plan, state } = session();
  hook('SessionStart', { source: 'startup' });
  mkdirSync(dirname(plan));
  const save = (text) => {
    writeFileSync(plan, text);
    tool('Write', { file_path: plan }, {});
  };
  save('- [ ] a\n- [ ] b\n');
  save('- [x] a\n- [ ] b\n');
  assert.equal(state().durations.length, 1);
});

test('a new plan in the same session starts fresh', () => {
  const { hook, tool, plan, statusline } = session();
  hook('SessionStart', { source: 'startup' });
  mkdirSync(dirname(plan));
  const save = (text) => {
    writeFileSync(plan, text);
    tool('Write', { file_path: plan }, {});
  };
  save('- [ ] a\n- [ ] b\n');
  save('- [x] a\n- [x] b\n');
  save('- [ ] c\n- [ ] d\n- [ ] e\n- [ ] f\n');
  save('- [x] c\n- [ ] d\n- [ ] e\n- [ ] f\n');
  assert.equal(statusline(), '███░░░░░░░  1 of 4 tasks');
});

test('a TodoWrite list is counted whole', () => {
  const { hook, tool, statusline } = session();
  hook('SessionStart', { source: 'startup' });
  tool('TodoWrite', {
    todos: [
      { content: 'a', status: 'completed' },
      { content: 'b', status: 'in_progress' },
    ],
  });
  assert.equal(statusline(), '█████░░░░░  1 of 2 tasks');
});

test('session start prints the rule', () => {
  const { hook } = session();
  const printed = hook('SessionStart', { source: 'startup' });
  assert.match(printed, /^# Plan progress/);
  assert.match(printed, /Write every step you expect before you start/);
});

test('time waiting for the user is not counted', async () => {
  const { hook, create, update, state } = session();
  hook('SessionStart', { source: 'startup' });
  hook('UserPromptSubmit');
  create('1');
  update('1', 'in_progress');
  hook('Stop');
  const { workMs } = state();
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(state().working, false);
  hook('UserPromptSubmit');
  update('1', 'completed');
  assert.equal(state().working, true);
  assert.ok(state().workMs === workMs);
  assert.ok(state().mark - workMs < 350);
});

test('no estimate before three tasks are done, then a range', () => {
  const plan = { total: 8, first: 8, history: {} };
  assert.equal(
    estimate({ ...plan, done: 2, durations: [10 * MINUTE, 12 * MINUTE] }),
    null,
  );
  const three = estimate({
    ...plan,
    done: 3,
    durations: [8, 10, 12].map((minutes) => minutes * MINUTE),
  });
  assert.ok(three.low < 50 * MINUTE && three.high > 50 * MINUTE);
  const six = estimate({
    ...plan,
    total: 11,
    first: 11,
    done: 6,
    durations: [8, 10, 12, 8, 10, 12].map((minutes) => minutes * MINUTE),
  });
  assert.ok(six.high - six.low < three.high - three.low);
});

test('the low end is never under the quickest task seen, times the tasks left', () => {
  const durations = [1, 5, 12].map((minutes) => minutes * MINUTE);
  const { low } = estimate({
    total: 8,
    first: 8,
    done: 3,
    durations,
    history: {},
  });
  assert.equal(low, 5 * MINUTE);
});

test('a turn that starts without a prompt is timed from its first tool call', () => {
  const { hook, tool, plan, state } = session();
  hook('SessionStart', { source: 'startup' });
  hook('UserPromptSubmit');
  hook('Stop');
  assert.equal(state().working, false);
  mkdirSync(dirname(plan));
  writeFileSync(plan, '- [ ] a\n');
  tool('Write', { file_path: plan }, {});
  assert.equal(state().working, true);
  hook('Stop');
  assert.equal(state().working, false);
});

test('steps ticked together are timed as one and bring one reminder', () => {
  const { hook, tool, plan, state } = session();
  hook('SessionStart', { source: 'startup' });
  mkdirSync(dirname(plan));
  const save = (text) => {
    writeFileSync(plan, text);
    return tool('Write', { file_path: plan }, {});
  };
  assert.equal(save('- [ ] a\n- [ ] b\n- [ ] c\n- [ ] d\n'), '');
  assert.equal(save('- [x] a\n- [ ] b\n- [ ] c\n- [ ] d\n'), '');
  const said = JSON.parse(save('- [x] a\n- [x] b\n- [x] c\n- [ ] d\n'));
  assert.match(
    said.hookSpecificOutput.additionalContext,
    /2 steps were marked done at once/,
  );
  assert.equal(state().durations.length, 2);
  assert.equal(save('- [x] a\n- [x] b\n- [x] c\n- [x] d\n'), '');
});

test('a failed step is shown, left out of the estimate, and ends the plan', () => {
  const { hook, tool, plan, state, statusline } = session();
  hook('SessionStart', { source: 'startup' });
  mkdirSync(dirname(plan));
  const save = (text) => {
    writeFileSync(plan, text);
    tool('Write', { file_path: plan }, {});
  };
  save('- [ ] a\n- [ ] b\n- [ ] c\n');
  save('- [x] a\n- [ ] (failed) b: blocked\n- [ ] c\n');
  assert.equal(state().failed, 1);
  assert.equal(statusline(), '███░░░░░░░  1 of 3 tasks · 1 failed');
  save('- [x] a\n- [ ] (failed) b: blocked\n- [x] c\n');
  assert.equal(statusline(), '✗  2 of 3 tasks done · 1 failed');
  assert.equal(
    estimate({
      total: 6,
      first: 6,
      done: 3,
      failed: 3,
      durations: [1, 2, 3],
      history: {},
    }),
    null,
  );
});

test('the row starts with a spinner while Claude works', () => {
  const { data, hook, tool, plan } = session();
  hook('SessionStart', { source: 'startup' });
  hook('UserPromptSubmit');
  mkdirSync(dirname(plan));
  writeFileSync(plan, '- [ ] a\n- [ ] b\n');
  tool('Write', { file_path: plan }, {});
  const row = () =>
    execFileSync('node', [join(data, 'statusline.mjs')], {
      input: JSON.stringify({ session_id: 'one' }),
      encoding: 'utf8',
    }).replace(/\u001b\]8;;[^\u001b]*\u001b\\|\u001b\[[\d;]*m/g, '');
  assert.match(row(), /^[◐◓◑◒] ░/);
  hook('Stop');
  assert.match(row(), /^░/);
});

test('a turn that works without a plan says so and is nudged once', () => {
  const { hook, tool, statusline } = session();
  hook('SessionStart', { source: 'startup' });
  hook('UserPromptSubmit');
  assert.equal(statusline(), '');
  const said = [1, 2, 3, 4, 5].map(() => tool('Bash', { command: 'ls' }, {}));
  assert.equal(statusline(), 'working, no plan yet');
  assert.deepEqual(
    said.map((text) => text !== ''),
    [false, false, false, true, false],
  );
  assert.match(said[3], /4 tool calls with no plan/);
  hook('Stop');
  assert.equal(statusline(), '');
});

test('a turn that ends with a background command running says so, with no estimate', () => {
  const { data, hook, tool, create, update, statusline } = session();
  hook('SessionStart', { source: 'startup' });
  hook('UserPromptSubmit');
  [1, 2, 3, 4, 5].forEach((id) => create(`${id}`));
  [1, 2, 3, 4].forEach((id) => update(`${id}`, 'completed'));
  tool('Bash', { command: 'train' }, { backgroundTaskId: 'run1' });
  hook('Stop');
  assert.equal(
    statusline(),
    '████████░░  4 of 5 tasks · a background command is still running',
  );
  appendFileSync(
    join(data, 'transcript.jsonl'),
    `${JSON.stringify({ message: { content: '<task-notification><task-id>run1</task-id></task-notification>' } })}\n`,
  );
  tool('Read', { file_path: join(data, 'nothing') }, {});
  hook('Stop');
  assert.match(statusline(), /4 of 5 tasks · .*min left$/);
});

test('one slow task moves the estimate less than it moves the average', () => {
  const durations = [2, 2, 3, 3, 40].map((minutes) => minutes * MINUTE);
  const { low, typical } = estimate({
    total: 10,
    first: 10,
    done: 5,
    durations,
    history: {},
  });
  assert.equal(typical, 3 * MINUTE);
  assert.ok(low < 5 * 3 * MINUTE);
});

test('the time the open task has run comes off the estimate, then adds to it', () => {
  const { data, hook, tool, plan, statusline } = session();
  hook('SessionStart', { source: 'startup' });
  mkdirSync(dirname(plan));
  writeFileSync(plan, '- [ ] a\n');
  tool('Write', { file_path: plan }, {});
  const path = join(data, 'sessions', 'one.json');
  const shown = (running) => {
    writeFileSync(
      path,
      JSON.stringify({
        done: 3,
        total: 6,
        first: 6,
        plan,
        low: 20 * MINUTE,
        high: 40 * MINUTE,
        typical: 10 * MINUTE,
        workMs: running * MINUTE,
        workingSince: null,
        mark: 0,
      }),
    );
    return statusline();
  };
  assert.match(shown(0), /20 to 40 min left/);
  assert.match(shown(6), /14 to 34 min left/);
  assert.match(shown(25), /10 to 45 min left/);
});

test('estimates are scored when the plan finishes', () => {
  const { data, hook, tool, plan, state } = session();
  hook('SessionStart', { source: 'startup' });
  mkdirSync(dirname(plan));
  const save = (done) => {
    const lines = [0, 1, 2, 3, 4].map(
      (step) => `- [${step < done ? 'x' : ' '}] step ${step}`,
    );
    writeFileSync(plan, `${lines.join('\n')}\n`);
    tool('Write', { file_path: plan }, {});
  };
  [0, 1, 2, 3, 4].forEach(save);
  assert.equal(state().predictions.length, 2);
  save(5);
  assert.deepEqual(state().predictions, []);
  const [scored] = readFileSync(join(data, 'accuracy.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(scored.predictions.length, 2);
  assert.ok(scored.predictions.every(({ actual }) => actual >= 0));
  const report = execFileSync(
    'node',
    [join(root, 'scripts', 'accuracy.mjs'), data],
    { encoding: 'utf8' },
  );
  assert.match(report, /2 estimates from 1 finished plans/);
});

test('past sessions that grew stretch only the upper end', () => {
  const now = {
    total: 8,
    first: 8,
    done: 3,
    durations: [8, 10, 12].map((minutes) => minutes * MINUTE),
  };
  const grew = { first: 8, final: 12 };
  const plain = estimate({ ...now, history: {} });
  const stretched = estimate({ ...now, history: { a: grew, b: grew, c: grew } });
  assert.equal(stretched.low, plain.low);
  assert.ok(stretched.high > plain.high);
});

test('past plans that fell outside their ranges widen the range', () => {
  const now = {
    total: 8,
    first: 8,
    done: 3,
    durations: [8, 10, 12].map((minutes) => minutes * MINUTE),
    history: {},
  };
  const missed = { predictions: [{ low: 10, high: 20, actual: 25 }] };
  const plain = estimate(now);
  assert.deepEqual(estimate({ ...now, record: [missed, missed] }), plain);
  const wide = estimate({ ...now, record: [missed, missed, missed] });
  assert.equal(
    Math.round(wide.high - wide.low),
    Math.round(2 * (plain.high - plain.low)),
  );
  assert.equal(
    Math.round(wide.high + wide.low),
    Math.round(plain.high + plain.low),
  );
  assert.deepEqual(wide.computed, plain.computed);
});

test('the widening is learned from the range before it was widened', () => {
  const shown = {
    predictions: [
      { low: 0, high: 30, computed: { low: 10, high: 20 }, actual: 25 },
    ],
  };
  const held = { predictions: [{ low: 10, high: 20, actual: 15 }] };
  assert.equal(stretch([shown, shown, shown]), 2);
  assert.equal(stretch([held, held, held]), 1);
  assert.equal(stretch([shown, held, held, held, held]), 1);
});

test('a plan run after three missed plans shows the wider range and keeps the first one', () => {
  const { data, hook, tool, plan, state } = session();
  const missed = { predictions: [{ low: 10, high: 20, actual: 25 }] };
  writeFileSync(
    join(data, 'accuracy.jsonl'),
    [missed, missed, missed].map((line) => `${JSON.stringify(line)}\n`).join(''),
  );
  hook('SessionStart', { source: 'startup' });
  mkdirSync(dirname(plan));
  const save = (done) => {
    const lines = [0, 1, 2, 3, 4].map(
      (step) => `- [${step < done ? 'x' : ' '}] step ${step}`,
    );
    writeFileSync(plan, `${lines.join('\n')}\n`);
    tool('Write', { file_path: plan }, {});
  };
  [0, 1, 2, 3, 4].forEach(save);
  const [{ high, computed }] = state().predictions;
  const middle = (computed.low + computed.high) / 2;
  assert.equal(Math.round(high - middle), Math.round(2 * (computed.high - middle)));
  assert.equal(state().high, state().predictions.at(-1).high);
  save(5);
  const scored = readFileSync(join(data, 'accuracy.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(scored.length, 4);
  assert.ok(scored.at(-1).predictions.every(({ computed: first }) => first.high > 0));
});

test('setup keeps an existing status line and can run twice', () => {
  const { data, hook, create, setup } = session();
  hook('SessionStart', { source: 'startup' });
  create('1');
  const settings = join(data, 'settings.json');
  writeFileSync(
    settings,
    JSON.stringify({ model: 'x', statusLine: { type: 'command', command: 'echo theirs', padding: 1 } }),
  );
  setup();
  setup();
  const { model, statusLine } = JSON.parse(readFileSync(settings));
  assert.equal(model, 'x');
  assert.equal(statusLine.padding, 1);
  const shown = execFileSync('sh', ['-c', statusLine.command], {
    input: JSON.stringify({ session_id: 'one' }),
    encoding: 'utf8',
  });
  assert.match(
    shown.replace(/\u001b\[[\d;]*m/g, ''),
    /^theirs\n.*░░░░░░░░░░  0 of 1 tasks/,
  );
  writeFileSync(join(data, 'statusline.mjs'), '');
  execFileSync('rm', [join(data, 'statusline.mjs')]);
  const after = execFileSync('sh', ['-c', statusLine.command], {
    input: '{}',
    encoding: 'utf8',
  });
  assert.equal(after, 'theirs\n');
});
