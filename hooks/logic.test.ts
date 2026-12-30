import { describe, expect, test } from 'claude-code/testing'

import { describeCall, errorLine, modelName, testSummary } from './actions'
import { applyPlan, formatTime, isSlow, mergeSteps, newStep, replan, timeLeft } from './steps'
import { stringsFor } from './strings'

const en = stringsFor('en')

describe('steps', () => {
  test('a plan call moves the list', () => {
    const list = [newStep('a', 'in_progress'), newStep('b', 'pending'), newStep('c', 'pending')]
    const states = (call: object) => applyPlan(list, call).map(step => step.status[0]).join('')
    expect(states({ advance: true })).toBe('cip')
    expect(states({ done: [1, 9], start: 3 })).toBe('cpi')
    expect(states({ start: 2 })).toBe('pip')
  })

  test('a rewritten list keeps what each step did, and no more', () => {
    const old = { ...newStep('a', 'in_progress'), startedAt: 5, actions: 3 }
    expect(mergeSteps([old], [newStep('new', 'completed'), newStep('a', 'completed')], 9)[1]).toMatchObject({
      startedAt: 5,
      endedAt: 9,
      actions: 3,
    })
    const twice = mergeSteps([old, newStep('a', 'pending')], [newStep('a', 'completed'), newStep('a', 'in_progress')], 9)
    expect(twice[1]).toMatchObject({ startedAt: 9, actions: 0 })
    expect(mergeSteps([old], [newStep('b', 'in_progress')], 9)[0]).toMatchObject({ startedAt: 9, actions: 0 })
  })

  test('a new request keeps what the ones before did or left', () => {
    const at = (label: string, status: 'pending' | 'in_progress' | 'completed') => ({ ...newStep(label, status), startedAt: 1, actions: 2 })
    const before = [at('done', 'completed'), at('log', 'completed'), at('half', 'in_progress'), at('later', 'pending')]
    const names = (list: { label: string; status: string }[]) => list.map(step => `${step.label}:${step.status}`)

    const fresh = replan([], before, [newStep('new', 'in_progress'), newStep('log', 'pending'), newStep('later', 'pending')], true, 9)
    expect(names(fresh.earlier)).toEqual(['done:completed', 'log:completed', 'half:pending'])
    expect(fresh.earlier[2]).toMatchObject({ startedAt: 1, endedAt: 9 })
    expect(names(fresh.steps)).toEqual(['new:in_progress', 'log:pending', 'later:pending'])
    expect(fresh.steps[1]!.actions).toBe(0)

    // Taken up again, a step leaves the ones behind.
    const again = replan(fresh.earlier, [], [newStep('half', 'in_progress')], true, 20)
    expect(names(again.earlier)).toEqual(['done:completed', 'log:completed'])
    expect(again.steps[0]).toMatchObject({ startedAt: 20, actions: 2 })

    // Within one request, a step that leaves the plan was given up.
    const same = replan([], before, [newStep('new', 'pending')], false, 9)
    expect(names(same.earlier)).toEqual(['done:completed', 'log:completed'])
  })

  test('time left and slowness come from the finished steps', () => {
    const done = { ...newStep('a', 'completed'), startedAt: 0, endedAt: 100_000 }
    const now = { ...newStep('b', 'in_progress'), startedAt: 100_000 }
    const list = [done, now, newStep('c', 'pending')]
    expect(timeLeft([now], 0)).toBeUndefined()
    expect(timeLeft(list, 140_000)).toBe(160_000)
    expect(isSlow(list, 290_000)).toBe(false)
    expect(isSlow(list, 301_000)).toBe(true)
  })

  test('times read short', () => {
    expect([0, 59_000, 60_000, 65_000, 725_000, 3_600_000, 3_900_000].map(formatTime)).toEqual([
      '0s', '59s', '1m', '1m 5s', '12m', '1h', '1h 5m',
    ])
  })
})

describe('actions', () => {
  test('a call is told in words, in both languages', () => {
    expect(describeCall('Edit', { file_path: 'C:\\x\\a.ts' }, en)).toEqual({ text: 'Edits a.ts', file: 'a.ts' })
    expect(describeCall('Read', { file_path: '/x/a.ts' }, stringsFor('pt-BR')).text).toBe('Lê a.ts')
    expect(describeCall('mcp__trello__get_card', {}, en).text).toBe('get card (trello)')
    expect(describeCall('mcp__00000000-1111-2222-3333-444444444444__reply', {}, en).text).toBe('reply')
  })

  test('test summaries', () => {
    expect(testSummary('Tests:       1 failed, 11 passed, 12 total')).toEqual({ passed: 11, total: 12 })
    expect(testSummary('      Tests  1 failed | 11 passed (12)')).toEqual({ passed: 11, total: 12 })
    expect(testSummary('=== 1 failed, 11 passed in 1.20s ===')).toEqual({ passed: 11, total: 12 })
    expect(testSummary('ℹ tests 12\nℹ pass 11')).toEqual({ passed: 11, total: 12 })
    expect(testSummary('no tests here')).toBeUndefined()
  })

  test('errors and model names', () => {
    expect(errorLine('Exit code 1\nno such file', en)).toBe('no such file')
    expect(errorLine('Exit code 2', en)).toBe('Exit code 2')
    expect(errorLine('', en)).toBe('error with no text')
    expect(errorLine('Exit code 1\n✔ no discount (1ms)\n✖ half off (2ms)\nℹ tests 2', en)).toBe('✖ half off (2ms)')
    expect(errorLine('TAP version 13\nok 1 - a\nnot ok 2 - b', en)).toBe('not ok 2 - b')
    expect(errorLine('✓ built\nno such file', en)).toBe('no such file')
    expect(['claude-haiku-5-5', 'claude-haiku-4-5-20251001', 'other'].map(modelName)).toEqual(['Haiku 5.5', 'Haiku 4.5', 'other'])
  })
})
