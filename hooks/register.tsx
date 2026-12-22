import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Progress, Task } from '../types'

const PANE = 'tasks'
const DATA = '.claude/plugins/data/plan-progress-plan-progress'
const FAILED = /^\(failed\)/i
const WAITING = /^\(waiting\)/i
const BOX = /^\s*[-*] \[([ xX])\] (.*)$/
const PLAN_TOOLS = ['Write', 'Edit', 'MultiEdit', 'TaskCreate', 'TaskUpdate', 'TodoWrite']

const ROW = /\d+ of \d+ tasks/
const BAR_END = '\u001b[22;39m'
const BAR_START = '\u001b[32m'
const FRAMES = '◐◓◑◒'
const SPINNER = /[◐◓◑◒] /
const PREFIX = /^\((?:failed|waiting)\)\s*/i
const TICK = 180
const STALE = 60_000
const DONE_BY = / · done by [^\u001b·\n]*/
const shown = { text: '', at: 0 }
const INVERSE = '\u001b[7m'
const UPRIGHT = '\u001b[27m'
const LEAVES = ['escape', 'up']

const frame = atom({ plugin: 'plan-progress', key: 'frame' } as const, 0)

const isFocused = atom({ plugin: 'plan-progress', key: 'isFocused' } as const, false)

const progress = atom(
  { plugin: 'plan-progress', key: 'progress' } as const,
  null,
  { shape: 'progress-3' },
)

const listed = (text: string): Task[] =>
  text.split('\n').flatMap((line, index) => {
    const box = BOX.exec(line)

    if (!box) {
      return []
    }

    const text = box[2] ?? ''
    const isDone = box[1] !== ' '

    return [
      {
        line: index + 1,
        text,
        isDone,
        isFailed: !isDone && FAILED.test(text),
        isWaiting: !isDone && WAITING.test(text),
      },
    ]
  })

const load = async ($: EngineInterface): Promise<Progress | null> => {
  const home = await $.env.get('HOME')
  const id = await $.session.id()
  const folder = `${home}/${DATA}`

  try {
    const state = JSON.parse(await $.fs.read(`${folder}/sessions/${id}.json`))
    const tasks = listed(await $.fs.read(state.plan))

    return { plan: state.plan, tasks }
  } catch {
    return null
  }
}

const refresh = async ($: EngineInterface) => {
  const next = await load($)
  await update($, progress, () => next)
}

const drill = async ($: EngineInterface, plan: string, task: Task) => {
  const opened = await $.process
    .run(['code', '-g', `${plan}:${task.line}`])
    .catch(() => null)

  if (opened === null || opened.exitCode !== 0) {
    await $.process.run(['open', plan])
  }
}

const mark = (task: Task, running: string | null) => {
  if (task.isDone) {
    return '✓'
  }

  if (task.isFailed) {
    return '✗'
  }

  if (task.isWaiting) {
    return '◌'
  }

  return running ?? '○'
}

const COLOURS = { '✓': 'success', '✗': 'error', '◌': 'warning', '○': 'inactive' } as const

const turning: { timer: { cancel: () => void } | null } = { timer: null }

const spin = ($: EngineInterface) => {
  turning.timer ??= $.clock.every(TICK, () => void update($, frame, at => at + 1))
}

const rest = () => {
  turning.timer?.cancel()
  turning.timer = null
}

const show = ($: EngineInterface) =>
  $.ui
    .open({
      id: PANE,
      title: 'Tasks',
      focus: true,
      closeOnEscape: true,
      placement: 'full',
    })
    .catch(() => null)

export const register: Register = on => {
  let focused = false
  on('prompt.submit', ($, e, next) => {
    spin($)

    return next(e)
  })

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'plan-tasks',
      description: "Show this session's tasks, with a tick on each finished one",
    })
    await refresh($)

    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    spin($)
    const ran = await next(e)

    if (PLAN_TOOLS.includes(e.tool)) {
      await refresh($).catch(() => undefined)
    }

    return ran
  })

  on('turn.complete', async ($, e, next) => {
    rest()
    await refresh($)

    return next(e)
  })

  on('command.run', { command: 'plan-tasks' }, async $ => {
    await refresh($)
    const opened = await show($)

    return {
      text: opened?.isPlaced ? 'Task list opened.' : 'The task list could not open here.',
    }
  })

  on('ui.key', { component: 'Prompt' }, async ($, e, next) => {
    if (!focused) {
      if (e.key !== 'down' || e.ctrl || e.shift || e.meta) {
        return next(e)
      }

      const { text } = await $.prompt.read()
      const now = await read($, progress)

      if (text !== '' || now === null || now.tasks.length === 0) {
        return next(e)
      }

      focused = true
      await update($, isFocused, () => true)

      return {}
    }

    focused = false
    await update($, isFocused, () => false)

    if (e.key === 'return') {
      void show($)

      return {}
    }

    return LEAVES.includes(e.key) ? {} : next(e)
  })

  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const text = e.props.text

    if (text === null || !ROW.test(text)) {
      return next(e)
    }

    if (text !== shown.text) {
      shown.text = text
      shown.at = Date.now()
    }

    const isStale = Date.now() - shown.at > STALE
    const glyph = e.props.isWorking ? `${FRAMES[(await read($, frame)) % FRAMES.length]} ` : ''
    const isLit = await read($, isFocused)
    const drawn = text
      .split('\n')
      .map(line => {
        if (!ROW.test(line)) {
          return line
        }

        const timed = isStale ? line.replace(DONE_BY, '') : line
        const turned = timed.replace(SPINNER, '').replace(BAR_START, `${glyph}${BAR_START}`)

        return isLit ? `${turned.replace(BAR_END, `${BAR_END}${INVERSE}`)}${UPRIGHT}` : turned
      })
      .join('\n')

    return next({ ...e, props: { ...e.props, text: drawn } })
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const now = await read($, progress)
    const tasks = now?.tasks ?? []
    const open = tasks.findIndex(
      task => !task.isDone && !task.isFailed && !task.isWaiting,
    )
    const first = Math.max(open, 0)
    const plan = now?.plan ?? ''
    const running = turning.timer ? FRAMES[(await read($, frame)) % FRAMES.length] ?? '◐' : '◐'

    return (
      <Box flexDirection="column">
        {tasks.length === 0 ? <Text dimColor>No tasks yet.</Text> : null}
        {tasks.map((task, index) => (
          <Button
            key={`task:${task.line}`}
            plain
            dimColor={task.isDone}
            autoFocus={index === first ? true : undefined}
            onPress={() => drill($, plan, task)}
          >
            <Text color={COLOURS[mark(task, null) as keyof typeof COLOURS]}>
              {mark(task, index === open ? running : null)}
            </Text>{' '}
            {task.text.replace(PREFIX, '')}
          </Button>
        ))}
        <Text dimColor>
          up and down move · enter opens the task in its file · esc returns
        </Text>
      </Box>
    )
  })
}
