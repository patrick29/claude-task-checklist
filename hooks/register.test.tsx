import { expect, mock, test } from 'claude-code/testing'

const NAME = 'task-checklist'
const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

// Answers for the engine, and keeps the toasts.
function engine($: any, on: any) {
  const toasts: string[] = []
  const answer = { next: { result: {}, text: '' } as object }
  const clock = mock.clock(on, { now: 5_000_000 })
  mock.store(on)
  on('tool.call', () => answer.next)
  on('agent.spawn', () => ({ model: 'claude-haiku-5-5', agentId: 'sub' }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('turn.start', (_: any, e: any) => e)
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('audio.play', () => ({ value: undefined }))
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.toast', (_: any, e: any) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.render', (own: any, e: any) => {
    const { Text } = own.ui.resolve(e)
    return <Text>engine</Text>
  })

  const call = (tool: string, input: object = {}) => $.tool.call({ tool, ...input })
  const plan = (input: object) => call('mcp__ccd_turn__update_plan', input)
  const view = (component: 'AbovePrompt' | 'Pane', surface: string = 'desktop') =>
    $.ui.mount({
      plugin: NAME,
      component,
      surface,
      ...(component === 'Pane'
        ? {
            requestId: 'checklist',
            props: { title: '', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
          }
        : { props: { hasSurvey: false } }),
    })
  const says = async (ui: any, words: RegExp) => (await ui.find({ type: 'Text', text: words }))?.text
  return { answer, call, clock, plan, says, toasts, view }
}

test('a step keeps its files and errors, shown when it is opened', async ($, on) => {
  const { answer, call, plan, says, view } = engine($, on)
  await plan({ items: [{ content: 'Read', status: 'in_progress' }, { content: 'Write', status: 'pending' }] })
  await call('Edit', { file_path: '/x/lib.ts', old_string: 'a', new_string: 'b' })
  answer.next = { isError: true, result: '', text: 'Exit code 1\nmodule not found' }
  await call('Bash', { command: 'npm test', description: 'Run the tests' })
  await plan({ advance: true })

  const ui = await view('Pane')
  expect(await says(ui, /lib\.ts/)).toBeUndefined()
  await ui.press({ key: 'step-0' })
  expect(await says(ui, /lib\.ts/)).toBe('Files: lib.ts')
  expect(await says(ui, /✗/)).toBe('✗ Run the tests: module not found')
  await ui.unmount()
})

test('the bar and the checklist draw on every surface', async ($, on) => {
  const { plan, says, view } = engine($, on)
  await plan({ items: [{ content: 'Read', status: 'in_progress' }, { content: 'Write', status: 'pending' }] })
  await $.agent.spawn({ prompt: 'x', description: 'Review', subagentType: 'Explore' } as never)
  for (const surface of SURFACES) {
    const bar = await view('AbovePrompt', surface)
    expect(await says(bar, /in this step/)).toContain('1 subagent')
    await bar.unmount()
    const pane = await view('Pane', surface)
    expect(await says(pane, /0 of 2/)).toBe('0 of 2 steps')
    expect(await says(pane, /Explore/)).toContain('Haiku 5.5')
    // Drawn inside its step, so there is no section of its own.
    expect(await says(pane, /^Subagents$/)).toBeUndefined()
    await pane.unmount()
  }
})

test('a subagent with no checklist shows by itself, to its end', async ($, on) => {
  const { says, view } = engine($, on)
  await $.agent.spawn({ prompt: 'x', description: 'Review', subagentType: 'Explore' } as never)
  await $.turn.complete({ agentId: 'sub', reason: 'answer', answer: '', durationMs: 1, isAborted: false, turnId: 't' } as never)
  const pane = await view('Pane')
  expect(await says(pane, /^Subagents$/)).toBeDefined()
  expect(await says(pane, /^done/)).toBe('done · 0s')
  await pane.unmount()
})

test('TaskCreate and TaskUpdate keep a list too', async ($, on) => {
  const { answer, call, says, view } = engine($, on)
  for (const id of ['7', '8', '9']) {
    answer.next = { result: { task: { id } } }
    await call('TaskCreate', { subject: `Task ${id}`, description: '' })
  }
  await call('TaskUpdate', { taskId: '7', status: 'deleted' })
  await call('TaskUpdate', { taskId: '9', status: 'completed' })
  const pane = await view('Pane')
  expect(await says(pane, /1 of 2/)).toBe('1 of 2 steps')
  await pane.unmount()
})

test('the end is told once, and the list outlives the next prompt', async ($, on) => {
  const { call, clock, plan, says, toasts, view } = engine($, on)
  await plan({ items: [{ content: 'Only', status: 'in_progress' }] })
  await clock.advance(65_000)
  await call('mcp__ccd_turn__wrap_up', { recap: 'x' })
  await call('mcp__ccd_turn__wrap_up', { recap: 'x' })
  expect(toasts).toEqual(['1 step done in 1m 5s'])
  await $.prompt.submit({ text: 'hi' } as never)
  const bar = await view('AbovePrompt')
  expect(await says(bar, /All done/)).toBe('All done in 1m 5s 1 of 1')
  await bar.unmount()
  const pane = await view('Pane')
  expect(await says(pane, /1 of 1/)).toBe('1 of 1 step')
  await pane.unmount()
})

test('Details opens the checklist anew, even when it is already open', async ($, on) => {
  const { plan, view } = engine($, on)
  const calls: string[] = []
  on('ui.close', (_: any, e: any) => {
    calls.push(`close ${e.id}`)
    return { value: undefined }
  })
  on('ui.open', (_: any, e: any) => {
    calls.push(`open ${e.id}`)
    return { value: { isPlaced: true } }
  })
  await plan({ items: [{ content: 'Read', status: 'in_progress' }] })
  const bar = await view('AbovePrompt')
  await bar.press({ key: 'details' })
  await bar.press({ key: 'details' })
  expect(calls).toEqual(['close checklist', 'open checklist', 'close checklist', 'open checklist'])
  await bar.unmount()
})

test('/checklist opens the checklist', async ($, on) => {
  engine($, on)
  const calls: string[] = []
  on('ui.close', () => ({ value: undefined }))
  on('ui.open', (_: any, e: any) => {
    calls.push(e.id)
    return { value: { isPlaced: true } }
  })
  await $.command.run({ command: 'checklist', args: '' } as never)
  expect(calls).toEqual(['checklist'])
})

test('one checklist holds every request of the session', async ($, on) => {
  const { call, plan, says, view } = engine($, on)
  const item = (content: string, status: string) => ({ content, status })
  await plan({ items: [item('One', 'in_progress'), item('Two', 'pending')] })
  await plan({ advance: true })
  // Stopped halfway: the next request must not check off or lose step two.
  await $.prompt.submit({ text: 'something else' } as never)
  await call('mcp__ccd_turn__wrap_up', { recap: 'x' })
  await $.prompt.submit({ text: 'a third thing' } as never)
  await plan({ items: [item('Three', 'in_progress')] })
  await call('mcp__ccd_turn__wrap_up', { recap: 'x' })

  const pane = await view('Pane')
  expect(await says(pane, /of 3/)).toBe('2 of 3 steps')
  await pane.unmount()
  const bar = await view('AbovePrompt')
  expect(await says(bar, /on hold/)).toBe('Checklist on hold 2 of 3')
  await bar.unmount()
})

test('a message sent while Claude works keeps the request going', async ($, on) => {
  const { call, plan, says, view } = engine($, on)
  await $.turn.start({ turnId: 't' } as never)
  await plan({ items: [{ content: 'One', status: 'in_progress' }] })
  await $.prompt.submit({ text: 'and hurry' } as never)
  await call('mcp__ccd_turn__wrap_up', { recap: 'x' })
  await $.turn.complete({ reason: 'answer', answer: '', durationMs: 1, isAborted: false, turnId: 't' } as never)
  const pane = await view('Pane')
  expect(await says(pane, /of 1/)).toBe('1 of 1 step')
  await pane.unmount()
})
