import type { Step, StepStatus } from '../types'

export type PlanCall = {
  items?: { content: string; status: StepStatus }[]
  advance?: boolean
  done?: number[]
  start?: number
}

const SLOW_AFTER_MS = 180_000

export const newStep = (label: string, status: StepStatus): Step => ({
  label,
  status,
  actions: 0,
  files: [],
  commands: [],
  errors: [],
})

export const running = (steps: Step[]) => steps.find(step => step.status === 'in_progress')
export const doneCount = (steps: Step[]) => steps.filter(step => step.status === 'completed').length
export const isComplete = (steps: Step[]) => steps.length > 0 && doneCount(steps) === steps.length

// What the desktop app's plan tool asks for, as a new list.
export function applyPlan(steps: Step[], call: PlanCall): Step[] {
  if (call.items) return call.items.map(item => newStep(item.content, item.status))

  const status = steps.map(step => step.status)
  const move = (from: StepStatus, to: StepStatus) => {
    const at = status.indexOf(from)
    if (at !== -1) status[at] = to
  }
  if (call.advance) {
    move('in_progress', 'completed')
    move('pending', 'in_progress')
  }
  for (const position of call.done ?? []) {
    if (position - 1 in status) status[position - 1] = 'completed'
  }
  if (call.start !== undefined && call.start - 1 in status) {
    move('in_progress', 'pending')
    status[call.start - 1] = 'in_progress'
  }

  return steps.map((step, i) => ({ ...step, status: status[i]! }))
}

function stampTimes(step: Step, now: number): Step {
  const { startedAt, endedAt } = step
  if (step.status === 'pending') return { ...step, startedAt: undefined, endedAt: undefined }
  if (step.status === 'in_progress') return { ...step, startedAt: startedAt ?? now, endedAt: undefined }
  // A step that was never seen running has no duration to show.
  return { ...step, endedAt: startedAt === undefined ? undefined : (endedAt ?? now) }
}

// A rewritten list keeps what each step already did. The label names the step;
// with a repeated label, the first goes with the first, the second with the second.
export function mergeSteps(before: Step[], after: Step[], now: number): Step[] {
  const known = new Map<string, Step[]>()
  for (const step of before) known.set(step.label, [...(known.get(step.label) ?? []), step])

  return after.map(step => {
    const old = known.get(step.label)?.shift()
    return stampTimes(old ? { ...old, status: step.status } : step, now)
  })
}

// A rewritten list, with what the session must not forget. Done steps stay. Those
// left unfinished stay too when a new request brings its own list; within one
// request, a step that leaves the plan was given up.
export function replan(earlier: Step[], steps: Step[], next: Step[], isNewRequest: boolean, now: number) {
  const old = [
    ...(isNewRequest ? earlier.map(step => ({ step, isEarlier: true })) : []),
    ...steps.map(step => ({ step, isEarlier: false })),
  ]
  const isListed = ({ label }: Step, status?: StepStatus) =>
    next.some(step => step.label === label && (status === undefined || step.status === status))
  const stays = (step: Step) =>
    step.status === 'completed' ? !isListed(step, isNewRequest ? 'completed' : undefined) : isNewRequest && !isListed(step)

  const kept = old.filter(({ step }) => stays(step)).map(({ step }) => leaveBehind(step, now))
  // A step taken up again counts its time from now on.
  const again = old
    .filter(({ step }) => !stays(step))
    .map(({ step, isEarlier }) => (isEarlier && step.status !== 'completed' ? { ...step, startedAt: undefined, endedAt: undefined } : step))

  return { earlier: isNewRequest ? kept : [...earlier, ...kept], steps: mergeSteps(again, next, now) }
}

const leaveBehind = (step: Step, now: number): Step =>
  step.status === 'in_progress' ? { ...step, status: 'pending', endedAt: now } : step

export const elapsed = (x: { startedAt?: number; endedAt?: number }, now: number) =>
  x.startedAt === undefined ? undefined : Math.max(0, (x.endedAt ?? now) - x.startedAt)

export const workedMs = (steps: Step[], now: number) => steps.reduce((sum, step) => sum + (elapsed(step, now) ?? 0), 0)

function usualMs(steps: Step[]): number | undefined {
  const times = steps.filter(step => step.endedAt !== undefined).map(step => elapsed(step, 0)!)
  return times.length > 0 ? times.reduce((sum, ms) => sum + ms) / times.length : undefined
}

// Guessed from the steps that are done, so there is no guess before the first.
export function timeLeft(steps: Step[], now: number): number | undefined {
  const usual = usualMs(steps)
  if (usual === undefined || isComplete(steps)) return undefined
  return steps.reduce((sum, step) => {
    if (step.status === 'completed') return sum
    return sum + Math.max(0, usual - (elapsed(step, now) ?? 0))
  }, 0)
}

export function isSlow(steps: Step[], now: number): boolean {
  const step = running(steps)
  const ms = step ? (elapsed(step, now) ?? 0) : 0
  return ms > SLOW_AFTER_MS && ms > 2 * (usualMs(steps) ?? 0)
}

export function formatTime(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const [h, m, s] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
  const parts = h > 0 ? [`${h}h`, m > 0 ? `${m}m` : ''] : m > 0 ? [`${m}m`, s > 0 && m < 10 ? `${s}s` : ''] : [`${s}s`]
  return parts.filter(Boolean).join(' ')
}
