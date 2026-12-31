// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { surroundings } from './step-around.ts'
import type { Sight } from './window-view.ts'

const PAGE = ['Name', 'Phone', 'Client: Joan', 'Footer']
const around = (rows: string[]) => rows.join('|')
const sight = (rows: string[]) =>
  ({
    window: { appPid: 31, windowId: 12, identity: 'page' },
    around: around(rows),
    start: { rows: rows.length, of: (count: number) => around(rows.slice(0, count)) },
    screen: { cut: true },
  }) as unknown as Sight

/** Held from a short read of the first three rows, then asked about a later short read. */
async function same(now: string[], whole = PAGE) {
  const held = surroundings(async () => sight(whole))

  held.hold(sight(PAGE.slice(0, 3)))

  return held.same(sight(now))
}

test('a short read that only goes less far is the same place', async () => {
  assert.equal(await same(PAGE.slice(0, 2)), true)
})

// The page showed someone else while it was read, and was back by the time it was read whole.
test('a short read the whole one does not begin with is not the same place', async () => {
  assert.equal(await same(['Name', 'Phone', 'Client: Mary']), false)
})
