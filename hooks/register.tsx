import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Agent, PastRun, Run, Step, StepStatus } from '../types'
import { describeCall, errorLine, modelName, shorten, testSummary } from './actions'
import { applyPlan, doneCount, elapsed, formatTime, isComplete, isSlow, mergeSteps, newStep, replan, running, timeLeft, workedMs } from './steps'
import type { PlanCall } from './steps'
import { stringsFor } from './strings'

const PANE = 'checklist'
const COMMAND = 'checklist'
const REDRAW_MS = 20_000

const earlier = atom({ plugin: 'task-checklist', key: 'earlier' } as const, [])
const since = atom({ plugin: 'task-checklist', key: 'since' } as const, null)
const steps = atom({ plugin: 'task-checklist', key: 'steps' } as const, [])
const run = atom({ plugin: 'task-checklist', key: 'run' } as const, null)
const action = atom({ plugin: 'task-checklist', key: 'action' } as const, null)
const agents = atom({ plugin: 'task-checklist', key: 'agents' } as const, [])
const context = atom({ plugin: 'task-checklist', key: 'context' } as const, null)
const past = atom({ plugin: 'task-checklist', key: 'past' } as const, [])
const opened = atom({ plugin: 'task-checklist', key: 'opened' } as const, null)

// The desktop app's own task list: one tool keeps it, the other closes the turn.
const PLAN = 'mcp__ccd_turn__update_plan'
const WRAP_UP = 'mcp__ccd_turn__wrap_up'
const LIST_TOOLS = [PLAN, WRAP_UP, 'TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskGet', 'TaskList']

const outline = (color: string, inside: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${inside}</svg>`
const LOOK = {
  completed: {
    glyph: '✓',
    bar: 'success',
    svg: outline('#3fa34d', '<circle cx="8" cy="8" r="6.5"/><path d="M5.2 8.2l2 2 3.6-4"/>'),
  },
  in_progress: {
    glyph: '▸',
    bar: 'suggestion',
    svg: outline('#4a90e2', '<circle cx="8" cy="8" r="6.5" stroke-dasharray="3 2.1"/><circle cx="8" cy="8" r="2" fill="#4a90e2"/>'),
  },
  pending: { glyph: '·', bar: 'promptBorder', svg: outline('#8a8a8a', '<circle cx="8" cy="8" r="6.5"/>') },
} as const

const countActions = (list: Step[]) => list.reduce((n, step) => n + step.actions, 0)
const working = (list: Agent[]) => list.filter(agent => agent.status === 'working')
const add = (list: string[], item: string | undefined) => (item && !list.includes(item) ? [...list, item].slice(-30) : list)
const join = (parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' · ')

// Set from the settings as the plugin loads.
let s = stringsFor('en')
let hasSound = true
let ticker: Timer | undefined

// Times move on screen only while something runs.
async function syncTicker($: EngineInterface) {
  const isBusy = Boolean(running(await read($, steps))) || working(await read($, agents)).length > 0
  if (isBusy) {
    ticker ??= $.clock.every(REDRAW_MS, () => $.ui.invalidate('ui.render'))
  } else {
    ticker?.cancel()
    ticker = undefined
  }
}

// The checklist of the whole session.
const readAll = async ($: EngineInterface) => [...(await read($, earlier)), ...(await read($, steps))]

async function replaceSteps($: EngineInterface, next: Step[], isNewRequest: boolean) {
  const plan = replan(await read($, earlier), await read($, steps), next, isNewRequest, await $.clock.now())
  if (isNewRequest) {
    await update($, opened, () => null)
    await update($, run, () => null)
  }
  await update($, earlier, () => plan.earlier)
  await update($, steps, () => plan.steps)
  await changeSteps($, list => list)
}

async function changeSteps($: EngineInterface, change: (list: Step[]) => Step[]) {
  const now = await $.clock.now()
  const list = await update($, steps, before => mergeSteps(before, change(before), now))
  if (list.length > 0) await update($, since, was => was ?? now)
  const complete = isComplete(list)
  const ended: { run?: Run } = {}
  await update($, run, before => {
    ended.run = undefined
    if (list.length === 0) return null
    const current = !before || (before.finishedAt && !complete) ? { startedAt: now, actions: 0 } : before
    if (!complete || current.finishedAt) return current
    return (ended.run = { ...current, finishedAt: now })
  })
  if (ended.run) await announce($, list.length, ended.run)
  await syncTicker($)
}

async function announce($: EngineInterface, count: number, { startedAt, finishedAt = startedAt }: Run) {
  const ms = finishedAt - startedAt
  $.ui.toast(s.finished(s.steps(count), formatTime(ms)))
  if (hasSound) void $.audio.play({ asset: 'assets/done.wav' }).catch(() => undefined)
  const all = await readAll($)
  const own = (await read($, since)) ?? startedAt
  const session = { since: own, steps: all.length, ms: workedMs(all, finishedAt), actions: countActions(all) }
  // Read again: another session may have saved its own since.
  const saved = await $.store.get('past')
  const others = (Array.isArray(saved) ? (saved as PastRun[]) : []).filter(one => one.since !== own)
  const kept = [session, ...others].slice(0, 6)
  await update($, past, () => kept)
  await $.store.set('past', kept)
}

const changeAgent = ($: EngineInterface, id: string, change: (agent: Agent) => Partial<Agent>) =>
  update($, agents, list => list.map(agent => (agent.id === id ? { ...agent, ...change(agent) } : agent)))

// Opening an open pane only retitles it, so one left in a hidden side panel would stay hidden.
async function showPane($: EngineInterface) {
  await $.ui.close({ id: PANE })
  await $.ui.open({ id: PANE, title: s.title })
}

export const register: Register = (on, options) => {
  const { language, sound } = (options ?? {}) as { language?: string; sound?: boolean }
  s = stringsFor(language)
  hasSound = sound !== false
  // Task ids by step position: TaskUpdate names a task by its id alone.
  let taskIds: string[] = []
  // True from a prompt until its first list: that list adds to the session's.
  let isNewRequest = false
  // A message sent while Claude works belongs to the request under way.
  let isWorking = false

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: COMMAND, description: s.open })
    const kept = await $.store.get('past')
    if (Array.isArray(kept)) await update($, past, () => kept as PastRun[])
    await syncTicker($)

    return next(e)
  })

  on('command.run', { command: COMMAND }, async $ => {
    await showPane($)

    return { text: s.opened }
  })

  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('context')) {
      const { percent } = e.context
      await update($, context, () => (percent === undefined ? null : Math.round(percent)))
    }

    return next(e)
  })

  // The steps of a finished request move up; the next ones go below them.
  on('prompt.submit', async ($, e, next) => {
    const list = await read($, steps)
    if (!isWorking) isNewRequest = true
    if (list.length === 0 || isComplete(list)) {
      taskIds = []
      await update($, action, () => null)
      await update($, agents, team => team.filter(agent => agent.status === 'working' || agent.step !== undefined))
      await update($, earlier, before => [...before, ...list])
      await update($, steps, () => [])
      await changeSteps($, () => [])
    }

    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    const step = running(await read($, steps))?.startedAt
    const spawned = await next(e)
    if (spawned.agentId) {
      const agent: Agent = {
        id: spawned.agentId,
        title: e.description || e.subagentType,
        type: e.subagentType,
        model: modelName(spawned.model),
        status: 'working',
        startedAt: await $.clock.now(),
        step,
        actions: 0,
        errors: 0,
      }
      await update($, agents, list => [...list.filter(one => one.id !== agent.id), agent].slice(-200))
      await syncTicker($)
    }

    return spawned
  })

  // A resumed subagent works again under the id it had.
  on('turn.start', async ($, e, next) => {
    if (e.agentId) {
      await changeAgent($, e.agentId, () => ({ status: 'working', endedAt: undefined }))
      await syncTicker($)
    } else isWorking = true

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId) {
      const endedAt = await $.clock.now()
      const status = e.reason === 'answer' ? 'done' : e.reason === 'aborted' ? 'stopped' : 'failed'
      await changeAgent($, e.agentId, () => ({ status, endedAt, doing: undefined }))
      await syncTicker($)
    } else isWorking = false

    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const input = e as unknown as Record<string, unknown>

    // A subagent keeps a list of its own; only its activity shows here.
    if (e.agentId) {
      const id = e.agentId
      const { text } = describeCall(e.tool, input, s)
      await changeAgent($, id, agent => ({ actions: agent.actions + 1, doing: text }))
      const ran = await next(e)
      if (ran.deny !== undefined || ran.isError) await changeAgent($, id, agent => ({ errors: agent.errors + 1 }))

      return ran
    }

    if (LIST_TOOLS.includes(e.tool)) {
      if (e.tool === PLAN) {
        const plan = input as PlanCall
        if (plan.items) await replaceSteps($, applyPlan([], plan), isNewRequest)
        else await changeSteps($, list => applyPlan(list, plan))
        isNewRequest = false
      }
      // A turn that never touched the list must not check off what an earlier one left.
      if (e.tool === WRAP_UP && !isNewRequest) await changeSteps($, list => list.map(step => ({ ...step, status: 'completed' })))
      if (e.tool === 'TodoWrite' && Array.isArray(input.todos)) {
        const todos = input.todos as { content: string; status: StepStatus }[]
        await replaceSteps($, todos.map(todo => newStep(todo.content, todo.status)), isNewRequest)
        isNewRequest = false
      }
      if (e.tool === 'TaskUpdate') {
        const at = taskIds.indexOf(String(input.taskId))
        if (at !== -1 && input.status === 'deleted') {
          taskIds.splice(at, 1)
          await changeSteps($, list => list.filter((_, i) => i !== at))
        } else if (at !== -1 && input.status) {
          await changeSteps($, list => list.map((step, i) => (i === at ? { ...step, status: input.status as StepStatus } : step)))
        }
      }

      const ran = await next(e)
      const created = e.tool === 'TaskCreate' && (ran.result as { task?: { id?: string } } | undefined)?.task?.id
      if (created) {
        await changeSteps($, list => {
          taskIds[list.length] = String(created)
          return [...list, newStep(String(input.subject ?? ''), 'pending')]
        })
      }

      return ran
    }

    const id = e.tool_use_id
    const call = describeCall(e.tool, input, s)
    // The list may move on during the call: its result still goes to this step.
    const owner = running(await read($, steps))?.startedAt
    const changeOwner = async (change: (step: Step) => Partial<Step>) => {
      if (owner === undefined) return
      const apply = (list: Step[]) => list.map(step => (step.startedAt === owner ? { ...step, ...change(step) } : step))
      await update($, steps, apply)
      await update($, earlier, apply)
    }

    await update($, action, () => ({ id, text: call.text, isRunning: true }))
    await changeOwner(step => ({ actions: step.actions + 1, commands: add(step.commands, call.command) }))
    await update($, run, one => (one && !one.finishedAt ? { ...one, actions: one.actions + 1 } : one))
    try {
      const ran = await next(e)
      const failure = ran.deny ?? (ran.isError ? ran.text || String(ran.result ?? '') : undefined)
      if (failure !== undefined) {
        await changeOwner(step => ({ errors: [...step.errors, `${call.text}: ${errorLine(failure, s)}`].slice(-30) }))
      } else if (call.file) {
        await changeOwner(step => ({ files: add(step.files, call.file) }))
      }
      const tests = call.command && testSummary(ran.text ?? '')
      if (tests) await changeOwner(() => ({ tests }))

      return ran
    } finally {
      await update($, action, one => (one?.id === id ? { ...one, isRunning: false } : one))
    }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const list = await read($, steps)
    const all = await readAll($)
    const busy = working(await read($, agents))
    if (e.props.hasSurvey || (all.length === 0 && busy.length === 0)) return next(e)

    const { Box, Button, Progress, Text } = $.ui.resolve(e)
    const now = await $.clock.now()
    const doing = await read($, action)
    const percent = await read($, context)
    const step = running(list)
    const complete = isComplete(all)
    const slow = isSlow(list, now)
    const left = timeLeft(list, now)
    const errors = list.reduce((n, { errors }) => n + errors.length, 0)

    const label = complete
      ? s.allDone(formatTime(workedMs(all, now)))
      : step
        ? shorten(step.label, 60)
        : all.length > 0
          ? s.waiting
          : s.agentsOnly
    const progress =
      all.length > 0
        ? { value: doneCount(all), max: all.length, valueText: s.progress(doneCount(all), all.length) }
        : {}

    return (
      <Box flexDirection="column">
        <Progress label={label} {...progress} color={complete ? 'success' : slow ? 'warning' : undefined} />
        <Box gap="sm" justifyContent="space-between" alignItems="center">
          <Box gap="sm" flexShrink={1}>
            {errors > 0 && <Text color="error">{s.errors(errors)}</Text>}
            <Text dimColor wrap="truncate-end">
              {join([
                step && doing?.isRunning && shorten(doing.text, 60),
                step && s.inStep(formatTime(elapsed(step, now) ?? 0)) + (slow ? ` (${s.slow})` : ''),
                // Rounded to 5 seconds: it is a guess, and should look like one.
                left !== undefined && left > 0 && s.left(formatTime(Math.max(1, Math.round(left / 5000)) * 5000)),
                busy.length > 0 && s.agents(busy.length),
                percent !== null && s.context(percent),
              ])}
            </Text>
          </Box>
          <Button key="details" label={s.details} onPress={() => showPane($)} />
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    // Only these two draw the icons; the other surfaces get a character.
    const Svg = e.surface === 'desktop' || e.surface === 'vscode' ? $.ui.resolve(e).Svg : undefined
    const all = await readAll($)
    const team = await read($, agents)
    const doing = await read($, action)
    const percent = await read($, context)
    const open = await read($, opened)
    const own = await read($, since)
    const sessions = (await read($, past)).filter(one => own === null || one.since !== own).slice(0, 5)
    const now = await $.clock.now()
    const slow = isSlow(await read($, steps), now)
    const loose = team.filter(agent => agent.step === undefined || !all.some(step => step.startedAt === agent.step))

    const agentRow = (agent: Agent) => (
      <Box gap="sm" justifyContent="space-between">
        <Box flexDirection="column" flexShrink={1}>
          <Text>{agent.title}</Text>
          <Text dimColor size="caption">
            {join([
              agent.type,
              agent.model,
              s.actions(agent.actions),
              agent.errors > 0 && s.errors(agent.errors),
              agent.doing,
            ])}
          </Text>
        </Box>
        <Box flexShrink={0}>
          <Text
            tabular
            size="caption"
            color={agent.status === 'failed' ? 'error' : agent.status === 'done' ? 'success' : undefined}
          >
            {join([s.agent[agent.status], formatTime(elapsed(agent, now) ?? 0)])}
          </Text>
        </Box>
      </Box>
    )

    const stepRow = (step: Step, i: number) => {
      const look = LOOK[step.status]
      const isRunning = step.status === 'in_progress'
      const isOpen = open === i
      const ms = elapsed(step, now)
      const errors = step.errors.length > 0 && s.errors(step.errors.length)
      const own = step.startedAt === undefined ? [] : team.filter(agent => agent.step === step.startedAt)
      const frame = isRunning ? { borderStyle: 'round', borderColor: 'promptBorder' as const, paddingX: 1 } : {}
      return (
        <Box gap="sm" alignItems="stretch">
          <Box flexDirection="column" alignItems="center" flexShrink={0} width={2}>
            {Svg ? <Svg source={look.svg} alt={s.icon[step.status]} width={16} height={16} /> : <Text>{look.glyph}</Text>}
            {Svg && i < all.length - 1 && <Box flexGrow={1} width={0.2} backgroundColor="promptBorder" />}
          </Box>
          <Box flexDirection="column" flexGrow={1} flexShrink={1} gap="xs" marginBottom="sm" {...frame}>
            <Box gap="sm" justifyContent="space-between">
              <Button
                key={`step-${i}`}
                plain
                dimColor={step.status === 'pending'}
                label={join([step.label, errors])}
                onPress={() => update($, opened, was => (was === i ? null : i))}
              >
                {step.label}
                {errors && <Text color="error">{`  ${errors}`}</Text>}
              </Button>
              {ms !== undefined && (
                <Box flexShrink={0}>
                  <Text dimColor tabular>
                    {formatTime(ms)}
                  </Text>
                </Box>
              )}
            </Box>
            {isRunning && doing && (
              <Text dimColor={!slow} color={slow ? 'warning' : undefined}>
                {doing.isRunning ? s.now : s.last}: {doing.text}
              </Text>
            )}
            {isOpen && <Text dimColor>{s.actions(step.actions)}</Text>}
            {isOpen && step.tests && <Text dimColor>{s.tests(step.tests.passed, step.tests.total)}</Text>}
            {isOpen && step.files.length > 0 && (
              <Text dimColor>
                {s.files}: {step.files.join(', ')}
              </Text>
            )}
            {isOpen && step.commands.length > 0 && <Text dimColor>{s.commands}:</Text>}
            {isOpen && step.commands.slice(-8).map(command => <Text dimColor>• {command}</Text>)}
            {isOpen && step.errors.slice(-5).map(error => <Text color="error">✗ {error}</Text>)}
            {(isRunning || isOpen ? own : working(own)).map(agentRow)}
          </Box>
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap="md">
        {all.length === 0 && <Text dimColor>{s.empty}</Text>}
        {all.length > 0 && (
          <Box flexDirection="column" gap="sm">
            <Box justifyContent="space-between" alignItems="center">
              <Text size="heading" weight="semibold">
                {s.heading(doneCount(all), all.length)}
              </Text>
              <Text dimColor tabular>
                {formatTime(workedMs(all, now))}
              </Text>
            </Box>
            <Box gap={all.length > 20 ? undefined : 'xs'}>
              {all.map(step => (
                <Box flexGrow={1} height={e.surface === 'terminal' ? 1 : 0.3} backgroundColor={LOOK[step.status].bar} />
              ))}
            </Box>
            <Text dimColor size="caption">
              {join([s.actions(countActions(all)), percent !== null && s.context(percent)])}
            </Text>
          </Box>
        )}
        <Box flexDirection="column">{all.map(stepRow)}</Box>
        {loose.length > 0 && (
          <Box flexDirection="column" gap="sm">
            <Text weight="semibold">{s.agentsTitle}</Text>
            {loose.map(agentRow)}
          </Box>
        )}
        {sessions.length > 0 && (
          <Box flexDirection="column" gap="xs">
            <Text weight="semibold">{s.past}</Text>
            {sessions.map(run => (
              <Text dimColor size="caption">
                {join([s.took(s.steps(run.steps), formatTime(run.ms)), s.actions(run.actions)])}
              </Text>
            ))}
          </Box>
        )}
      </Box>
    )
  })
}
