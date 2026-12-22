import { describe, expect, test } from 'bun:test'

import { readingOf } from './checks'
import { untilShape } from './types'

const pull = { head: { sha: 'abc' } }
const run = (id: number, conclusion: string | null, name = `check ${String(id)}`) => ({
  id,
  name,
  status: conclusion ? 'completed' : 'in_progress',
  conclusion,
})
const state = (...args: Parameters<typeof readingOf>) => readingOf(...args).state

describe('the reading of a pull request', () => {
  test('passes only with a real success and nothing pending or failing', () => {
    expect(state(pull, [run(1, 'success'), run(2, 'skipped')], [])).toBe('passed')
    expect(state(pull, [], [{ id: 1, context: 'ci', state: 'success' }])).toBe('passed')
    expect(state(pull, [], [])).toBe('pending')
    expect(state(pull, [run(1, 'skipped'), run(2, 'neutral')], [])).toBe('pending')
    expect(state(pull, [run(1, 'success'), run(2, null)], [])).toBe('pending')
    expect(state(pull, [run(1, 'success')], [{ id: 1, context: 'ci', state: 'pending' }])).toBe(
      'pending',
    )
  })

  test('fails on any other conclusion, and names it', () => {
    for (const conclusion of ['failure', 'timed_out', 'cancelled', 'action_required', 'stale'])
      expect(readingOf(pull, [run(1, 'success'), run(2, conclusion)], [])).toMatchObject({
        state: 'failed',
        failed: ['check 2'],
      })
    expect(readingOf(pull, [], [{ id: 1, context: 'ci', state: 'error' }]).failed).toEqual(['ci'])
    expect(state({ ...pull, mergeable_state: 'dirty' }, [], [])).toBe('failed')
  })

  test('ignores a run a newer one of the same name replaced', () => {
    expect(state(pull, [run(1, 'cancelled', 'unit'), run(2, 'success', 'unit')], [])).toBe('passed')
    expect(state(pull, [run(2, 'cancelled', 'unit'), run(1, 'success', 'unit')], [])).toBe('failed')
  })

  test('a new commit or result is another reading; the order GitHub lists them is not', () => {
    const runs = [run(1, 'success'), run(2, 'success')]
    const { id } = readingOf(pull, runs, [])

    expect(readingOf(pull, [...runs].reverse(), []).id).toBe(id)
    expect(readingOf({ head: { sha: 'def' } }, runs, []).id).not.toBe(id)
    expect(readingOf(pull, [run(1, 'success'), run(3, 'success')], []).id).not.toBe(id)
  })
})

test('the condition needs a pull request and the three limits', () => {
  const until = {
    pullRequest: 'https://github.com/acme/site/pull/12',
    maxAttempts: 3,
    maxMinutes: 60,
    maxCostUsd: 5,
  }

  expect(untilShape.safeParse(until).success).toBe(true)
  for (const name of ['maxAttempts', 'maxMinutes', 'maxCostUsd'])
    expect(untilShape.safeParse({ ...until, [name]: undefined }).success).toBe(false)
  for (const pullRequest of [
    'https://github.com.evil.test/acme/site/pull/12',
    'https://github.com/acme/site/issues/12',
    'https://github.com/acme/site/pull/12/../../13',
  ])
    expect(untilShape.safeParse({ ...until, pullRequest }).success).toBe(false)
})
