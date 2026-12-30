export type StepStatus = 'pending' | 'in_progress' | 'completed'

export type Step = {
  label: string
  status: StepStatus
  /** Epoch ms. It also tells which step a call or a subagent belongs to. */
  startedAt?: number
  endedAt?: number
  actions: number
  /** Names of the files the editing tools changed. */
  files: string[]
  commands: string[]
  errors: string[]
  /** From the last test summary a command printed. */
  tests?: { passed: number; total: number }
}

export type Action = { id: string; text: string; isRunning: boolean }

export type Agent = {
  id: string
  title: string
  type: string
  model: string
  status: 'working' | 'done' | 'failed' | 'stopped'
  startedAt: number
  endedAt?: number
  /** `startedAt` of the step that called it. */
  step?: number
  actions: number
  errors: number
  doing?: string
}

/** The steps of one request, from the first to the last. */
export type Run = { startedAt: number; finishedAt?: number; actions: number }

/** The checklist of one session, as the sessions after it show it. */
export type PastRun = { since?: number; steps: number; ms: number; actions: number }

declare module 'claude-code' {
  interface PluginState {
    'task-checklist': {
      /** Steps of the requests before this one, done or left behind. */
      earlier: Step[]
      /** Steps of the current request. */
      steps: Step[]
      /** When the session got its first step; tells its checklist from the past ones. */
      since: number | null
      run: Run | null
      action: Action | null
      agents: Agent[]
      /** Context window fill, whole percent. */
      context: number | null
      past: PastRun[]
      /** Position of the step the person opened. */
      opened: number | null
    }
  }
}
