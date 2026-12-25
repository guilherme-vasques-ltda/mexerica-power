import { expect, test } from 'bun:test'

import { RECEIPT_WINDOW_MS } from './model'
import { createPersonalTasksService } from './store'

import type { Operation, RecordState } from './model'

const owner = { server: 'synthetic-server', teamId: 'synthetic-team', userId: 'synthetic-user' }
const issued = Date.parse('2026-12-16T16:00:00Z')
const deadline = issued + RECEIPT_WINDOW_MS
const command = {
  kind: 'item.create',
  id: '58510431-106f-42d6-82f3-e21a93e12cf3',
  opId: `${String(issued)}-${crypto.randomUUID()}`,
  fields: { title: 'Synthetic task', listId: 'inbox', priority: 'none', due: null },
} satisfies Operation

test.each([false, true])(
  'checks expiration after reading state, with prior receipt: %s',
  async (replay) => {
    let now = deadline
    let state: RecordState | null = null
    let advanceOnRead = false
    let commits = 0
    const service = createPersonalTasksService(
      {
        read() {
          if (advanceOnRead) now = deadline + 1

          return Promise.resolve(state)
        },
        commit(_owner, _key, _revision, next) {
          commits += 1
          state = next

          return Promise.resolve(true)
        },
      },
      'synthetic-key',
      () => now,
    )

    if (replay) {
      const written = await service.apply(owner, command)

      expect(written).toEqual({
        revision: 1,
        snapshot: {
          revision: 1,
          lists: [],
          items: [{ ...command.fields, id: command.id, rev: 1, completedAt: null }],
        },
      })
      expect(await service.apply(owner, command)).toEqual(written)
    }
    advanceOnRead = true
    await expect(service.apply(owner, command)).rejects.toMatchObject({
      code: 'personal_tasks_expired',
    })
    expect(commits).toBe(replay ? 1 : 0)
  },
)

test('a stored receipt keeps only the revision, never the list answered with it', async () => {
  const states: RecordState[] = []
  const service = createPersonalTasksService(
    {
      read: () => Promise.resolve(states.at(-1) ?? null),
      commit(_owner, _key, _revision, next) {
        states.push(structuredClone(next))

        return Promise.resolve(true)
      },
    },
    'synthetic-key',
    () => issued,
  )
  const { snapshot } = await service.apply(owner, command)

  expect(snapshot).not.toHaveProperty('receipts')
  expect(snapshot).toEqual(await service.snapshot(owner))
  expect(states.at(-1)?.receipts).toEqual([
    { opId: command.opId, fingerprint: expect.any(String), result: { revision: 1 } },
  ])
})

test('an operation that expires during a revision conflict cannot try a second write', async () => {
  let now = deadline
  let commits = 0
  const service = createPersonalTasksService(
    {
      read: () => Promise.resolve(null),
      commit() {
        commits += 1
        now = deadline + 1

        return Promise.resolve(commits > 1)
      },
    },
    'synthetic-key',
    () => now,
  )

  await expect(service.apply(owner, command)).rejects.toMatchObject({
    code: 'personal_tasks_expired',
  })
  expect(commits).toBe(1)
})
