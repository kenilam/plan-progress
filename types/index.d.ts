export type Task = {
  line: number
  text: string
  isDone: boolean
  isFailed: boolean
  isWaiting: boolean
}

export type Progress = { plan: string; tasks: Task[] }

declare module 'claude-code' {
  interface PluginState {
    'plan-progress': { progress: Shaped<Progress | null>; isFocused: boolean; frame: number }
  }
}
