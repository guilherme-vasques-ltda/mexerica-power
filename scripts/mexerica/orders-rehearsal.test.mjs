import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createOrdersDemo } from './orders-rehearsal.mjs'

test('both presentations use one bounded read and return the same filtered orders', async () => {
  for (const filter of ['all', 'today', 'late']) {
    const demo = createOrdersDemo()
    const result = await demo.read({ filter }, () => 42)

    assert.deepEqual(result, {
      source: 'Example orders',
      at: 42,
      rows: { all: ['A', 'B', 'C'], today: ['A'], late: ['B'] }[filter],
    })
    assert.equal(demo.reads(), 1)
  }
})

test('sharing, stale version, switch or revocation drops late results and blocks refresh', async () => {
  for (const patch of [
    { shared: true },
    { version: 2 },
    { account: 'other' },
    { person: 'other' },
    { allowed: false },
  ]) {
    const demo = createOrdersDemo()
    const request = { filter: 'all' }
    const pending = demo.read(request, Date.now)

    demo.change(patch)
    assert.equal(await pending, null)
    assert.equal(await demo.read(request, Date.now), null)
    assert.equal(demo.reads(), 1)
  }
})

test('no writes, arbitrary query, extra field, or stale result on failure', async () => {
  const demo = createOrdersDemo()

  for (const request of [
    { filter: 'all', action: 'write' },
    { filter: 'delete' },
    { url: 'example' },
    null,
  ]) {
    assert.equal(await demo.read(request, Date.now), null)
  }
  assert.equal(demo.reads(), 0)
  assert.equal(
    await demo.read({ filter: 'today' }, Date.now, () => Promise.reject(new Error('offline'))),
    null,
  )
})
