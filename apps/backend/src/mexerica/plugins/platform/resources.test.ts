import { expect, test } from 'bun:test'

import { ResourceTable, StaleGeneration } from './resources'

test('prepared resources are invisible until published, and discard undoes them', async () => {
  const table = new ResourceTable()
  const draft = table.prepare('k', 1)
  let live = 0

  draft.handler('a', () => 1)
  draft.listener(() => {
    live++

    return () => {
      live--
    }
  })
  expect(table.handler('k', 'a')).toBeUndefined()
  expect(await draft.discard()).toBe(0)
  expect(live).toBe(0)
  expect(table.publish(draft)).toBe('published')
})

test('one set per instance, and a dead generation can neither prepare nor publish', async () => {
  const table = new ResourceTable()
  const first = table.prepare('k', 1)
  const second = table.prepare('k', 1)

  first.handler('a', () => 1)
  expect(table.publish(first)).toBe('published')
  expect(table.publish(second)).toBe('exists')
  expect(table.handler('k', 'a')?.generation).toBe(1)
  expect(await table.release('k', 1)).toBe(0)
  expect(table.handler('k', 'a')).toBeUndefined()
  expect(() => table.prepare('k', 1)).toThrow(StaleGeneration)
  expect(table.publish(table.prepare('k', 2))).toBe('published')
})

test('a failing disposer stays blocked and is retried by the next release', async () => {
  const table = new ResourceTable()
  const draft = table.prepare('k', 1)
  let stuck = true

  draft.handler('a', () => 1)
  draft.listener(() => () => {
    if (stuck) throw new Error('x')
  })
  table.publish(draft)
  expect(await table.release('k', 1)).toBe(1)
  expect(table.handler('k', 'a')).toBeUndefined()
  stuck = false
  expect(await table.release('k', 1)).toBe(0)
  expect(table.count('k')).toBe(0)
})
