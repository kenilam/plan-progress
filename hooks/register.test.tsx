import { expect, test } from 'claude-code/testing'

const PLAN = '/work/.plan-progress/one.md'
const TASKS =
  '# Plan\n\n- [x] Read the code\n- [ ] Write the fix\n- [ ] (failed) Run the tests: blocked\n'

const PANE = {
  plugin: 'plan-progress',
  component: 'Pane',
  requestId: 'tasks',
  surface: 'terminal',
  props: {
    title: 'Tasks',
    isFocused: true,
    bodyColumns: 80,
    placement: 'full',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

test('the task list ticks finished tasks and opens one at its line', async ($, on) => {
  const ran: string[][] = []

  on('env.get', () => ({ value: '/home' }))
  on('session.id', () => ({ value: 'one' }))
  on('fs.read', (_, e) => ({
    value: e.path.endsWith('.json') ? JSON.stringify({ plan: PLAN }) : TASKS,
  }))
  on('process.run', (_, e) => {
    ran.push([...e.argv])

    return {
      value: {
        exitCode: 0,
        stdout: '',
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })
  on('command.register', () => ({ value: { command: 'plan-tasks' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(PANE)
  const done = await ui.find({ type: 'Button', key: 'task:3' })
  const open = await ui.find({ type: 'Button', key: 'task:4' })

  expect(done?.text).toBe('✓ Read the code')
  expect(open?.text).toBe('▸ Write the fix')
  expect((await ui.find({ type: 'Button', key: 'task:5' }))?.text).toBe(
    '✗ (failed) Run the tests: blocked',
  )

  await ui.press({ key: 'task:4' })

  expect(ran.at(-1)).toEqual(['code', '-g', `${PLAN}:4`])
  await ui.unmount()
})
