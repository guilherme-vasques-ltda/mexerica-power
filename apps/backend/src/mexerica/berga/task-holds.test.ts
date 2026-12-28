import { expect, test } from 'bun:test'

import { blockingHead, withTaskHolds } from './task-holds'

import type { BergaRequestView } from './dispatch-store'

const scope = { teamId: 'team', userId: 'me' }
const running: BergaRequestView = {
  id: 'work',
  title: 'Drafts',
  status: 'running',
  canStop: true,
  originSessionId: 'mine',
  createdAt: '',
  updatedAt: '',
  steps: ['a', 'b'].map((sessionId, index) => ({
    index,
    title: sessionId,
    sessionId,
    botId: 'bot',
    status: 'running',
  })),
}

test('live hold only for the right execution principal and current limit', () => {
  const item = {
    id: 'q',
    actorUserId: 'me',
    renderedText: '',
    source: 'test',
    receivedAt: '',
    usageHold: {},
  }

  expect(blockingHead(item, 'me')).toBe(true)
  expect(blockingHead(item, 'someone')).toBe(false)
  expect(blockingHead(undefined, 'me')).toBe(false)
  for (const until of ['bad', '2000-01-01T00:00:00Z']) {
    expect(blockingHead({ ...item, usageHold: { until } }, 'me')).toBe(false)
  }
  expect(blockingHead({ ...item, usageHold: undefined }, 'me')).toBe(false)
})

test('simultaneous jobs of the same specialist keep their own status on repeated reads', async () => {
  const read = async (owner: typeof scope, jobs: { sessionId: string; botId: string }[]) => {
    expect(owner).toEqual(scope)
    expect(jobs).toEqual([
      { sessionId: 'a', botId: 'bot' },
      { sessionId: 'b', botId: 'bot' },
    ])

    return new Set(['b'])
  }
  const page = [running]

  for (let i = 0; i < 2; i++) {
    const [result] = await withTaskHolds(scope, page, read)

    expect(result!.steps.map((step) => step.usageHeld)).toEqual([undefined, true])
  }
  expect(await withTaskHolds(scope, page, async () => new Set<string>())).toBe(page)
  expect(
    await withTaskHolds(scope, page, async () => {
      throw new Error('no access')
    }),
  ).toBe(page)
  expect(running.steps[1]!.usageHeld).toBeUndefined()
})

test('a question or a cancelled job never inherits the label', async () => {
  const page: BergaRequestView[] = [
    { ...running, status: 'stopped' },
    { ...running, steps: running.steps.map((step) => ({ ...step, status: 'waiting' })) },
  ]
  let checks = 0

  await withTaskHolds(scope, page, async () => {
    checks++

    return new Set(['a'])
  })
  expect(checks).toBe(0)
})
