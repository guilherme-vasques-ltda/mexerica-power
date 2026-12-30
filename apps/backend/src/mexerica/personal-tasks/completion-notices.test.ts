import { expect, test } from 'bun:test'

import { apply, emptySnapshot } from './model'

import type { Item, Snapshot } from './model'

const now = Date.parse('2026-12-29T12:00:00Z')
const id = 'b5a6e04e-a40b-4229-b419-0dad32e42d07'
const neighborId = 'a70e2ae8-1d5c-4af0-9249-9d5a75a20fa5'
const fields = { title: 'Review contract', listId: 'inbox', priority: 'none', due: null } as const
const opId = `${String(now)}-${crypto.randomUUID()}`
const create = (repeat: boolean) =>
  apply(
    emptySnapshot(),
    {
      kind: 'item.create',
      id,
      opId,
      fields: repeat
        ? { ...fields, due: { date: '2026-12-29' }, repeat: { every: 'day', interval: 1 } }
        : fields,
    },
    now,
  )
const watch = (snapshot: Snapshot, enabled: boolean) =>
  apply(snapshot, { kind: 'item.completion_notice', id, opId, baseRev: 1, enabled }, now)
const applyTask = (
  snapshot: Snapshot,
  item: Item,
  kind: 'item.complete' | 'item.archive' | 'item.delete',
) => apply(snapshot, { kind, id: item.id, opId, baseRev: item.rev }, now)

test('recurring completion points to the finished occurrence and stops following the series', () => {
  const snapshot = watch(create(true), true)
  const completed = applyTask(snapshot, snapshot.items[0]!, 'item.complete')
  const [next, done] = completed.items

  if (!next || !done) throw new Error('Expected one open task and one finished occurrence')
  expect(next.id).toBe(id)
  expect(next.due).toEqual({ date: '2026-12-30' })
  expect(done.occurrence).toBe('2026-12-29')
  expect(completed.completionNotices).toEqual([
    { taskId: done.id, completedAt: new Date(now).toISOString() },
  ])
  const twice = applyTask(completed, next, 'item.complete')

  expect(twice.completionNotices).toEqual(completed.completionNotices)
  expect(applyTask(twice, done, 'item.delete').completionNotices).toEqual([])
})

test('another task with the same title does not trip the watch, and removing it cancels it', () => {
  const snapshot = watch(create(false), true)
  const two = apply(snapshot, { kind: 'item.create', id: neighborId, opId, fields }, now)
  const neighborDone = applyTask(two, two.items[1]!, 'item.complete')

  expect(neighborDone.completionNotices).toEqual([{ taskId: id }])
  const canceled = watch(neighborDone, false)

  expect(applyTask(canceled, canceled.items[0]!, 'item.complete').completionNotices).toEqual([])
  expect(applyTask(snapshot, snapshot.items[0]!, 'item.archive').completionNotices).toEqual([])
})
