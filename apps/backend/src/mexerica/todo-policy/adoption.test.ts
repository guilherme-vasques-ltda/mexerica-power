import { expect, test } from 'bun:test'

import { observeTodoAdoption } from './adoption'

const scope = { teamId: 'team', userId: 'owner', sessionId: 'task' }
const update = (toolCallId: string) =>
  ({
    kind: 'tool',
    title: 'Read',
    toolCallId,
    status: 'completed',
    acpCall: { started: false },
  }) as const

test('deduplicates replayed updates, excludes a denied call, and emits after the third actual call', async () => {
  const notices: unknown[] = []
  const { observe, flush } = observeTodoAdoption(
    scope,
    (frame) => notices.push(frame),
    async () => true,
  )

  observe(update('1'))
  observe(update('1'))
  observe({ ...update('2'), acpCall: { started: false, didNotRun: true } })
  observe(update('3'))
  await flush()
  expect(notices).toEqual([])
  observe(update('4'))
  observe(update('5'))
  await flush()
  expect(notices).toEqual([{ type: 'atlas-turn-guard', guard: 'organize-steps' }])
})

test('does not remind if a native list is opened or the stored claim declines', async () => {
  const notices: unknown[] = []
  const { observe, flush } = observeTodoAdoption(
    scope,
    (frame) => notices.push(frame),
    async () => false,
  )
  const withList = observeTodoAdoption(
    scope,
    (frame) => notices.push(frame),
    async () => true,
  )

  withList.observe({ ...update('list'), acpCall: { started: false, tool: 'TodoWrite' } })
  for (const id of ['1', '2', '3', '4']) {
    observe(update(id))
    withList.observe(update(id))
  }
  await Promise.all([flush(), withList.flush()])
  expect(notices).toEqual([])
})

test('a checklist the agent reports itself counts as a native list, and approves nothing', async () => {
  const notices: unknown[] = []
  const { observe, plan, flush } = observeTodoAdoption(
    scope,
    (frame) => notices.push(frame),
    async () => true,
  )

  plan()
  for (const id of ['1', '2', '3', '4']) observe(update(id))
  await flush()
  expect(notices).toEqual([])
})
