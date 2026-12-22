export type Task = { line: number; isDone: boolean; text: string }

export type Progress = { plan: string; tasks: Task[] }

declare module 'claude-code' {
  interface PluginState {
    'plan-progress': { progress: Shaped<Progress | null>; isFocused: boolean }
  }
}
