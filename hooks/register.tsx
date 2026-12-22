import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Progress, Task } from '../types'

const PANE = 'tasks'
const DATA = '.claude/plugins/data/plan-progress-plan-progress'
const BOX = /^\s*[-*] \[([ xX])\] (.*)$/
const BAR = /^(█*)(░*)(.*?)( ✓)?$/
const LINK = /\u001b\]8;;[^\u001b]*\u001b\\/g
const PLAN_TOOLS = ['Write', 'Edit', 'MultiEdit', 'TaskCreate', 'TaskUpdate', 'TodoWrite']

const progress = atom(
  { plugin: 'plan-progress', key: 'progress' } as const,
  null,
  { shape: 'progress-1' },
)

const listed = (text: string): Task[] =>
  text.split('\n').flatMap((line, index) => {
    const box = BOX.exec(line)

    return box ? [{ line: index + 1, isDone: box[1] !== ' ', text: box[2] ?? '' }] : []
  })

const load = async ($: EngineInterface): Promise<Progress | null> => {
  const home = await $.env.get('HOME')
  const id = await $.session.id()
  const folder = `${home}/${DATA}`

  try {
    const state = JSON.parse(await $.fs.read(`${folder}/sessions/${id}.json`))
    await $.process.run(['touch', `${folder}/sessions/${id}.band`])
    const shown = await $.process.run(['node', `${folder}/statusline.mjs`], {
      stdin: JSON.stringify({ session_id: id, band: true }),
    })
    const tasks = listed(await $.fs.read(state.plan))

    return { row: shown.stdout.replace(LINK, '').trim(), plan: state.plan, tasks }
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

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await refresh($)

    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const ran = await next(e)

    if (PLAN_TOOLS.includes(e.tool)) {
      await refresh($).catch(() => undefined)
    }

    return ran
  })

  on('turn.complete', async ($, e, next) => {
    await refresh($)

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const now = await read($, progress)

    if (e.props.hasSurvey || now === null || now.row === '') {
      return next(e)
    }

    const { Button, Text } = $.ui.resolve(e)
    const [, filled = '', left = '', words = now.row, tick = ''] =
      BAR.exec(now.row) ?? []

    return (
      <Button
        key="row"
        plain
        label="Open the task list"
        onPress={() =>
          $.ui.open({
            id: PANE,
            title: 'Tasks',
            focus: true,
            closeOnEscape: true,
            placement: 'full',
          })
        }
      >
        <Text color="success">{filled}</Text>
        <Text color="success" dimColor>
          {left}
        </Text>
        {words}
        <Text color="success">{tick}</Text>
      </Button>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const now = await read($, progress)
    const tasks = now?.tasks ?? []
    const open = tasks.findIndex(task => !task.isDone)
    const first = Math.max(open, 0)
    const plan = now?.plan ?? ''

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
            <Text color="success">{task.isDone ? '✓' : '□'}</Text> {task.text}
          </Button>
        ))}
        <Text dimColor>
          up and down move · enter opens the task in its file · esc returns
        </Text>
      </Box>
    )
  })
}
