import assert from 'node:assert/strict'
import test from 'node:test'

import { chromePageDispatch, dispatchObservedPageClick } from './chrome-page-dispatch.ts'
import type { Observation } from './observation.ts'

const signal = new AbortController().signal

function fixture() {
  const seen: string[] = []
  let acknowledged = true
  const click = {
    tag: 'same-control',
    async send() {
      seen.push('click')

      return { result: 'unknown' as const, finished: false }
    },
    async stop() {
      seen.push('stop')

      return acknowledged
    },
  }
  const plan = {
    allowed: () => true,
    async check() {
      seen.push('guard')

      return true
    },
    async mark() {
      seen.push('mark')

      return () => true
    },
    async beforeWrite() {
      seen.push('before-write')

      return true
    },
  }

  return {
    seen,
    click,
    plan,
    acknowledge: (state: boolean) => {
      acknowledged = state
    },
  }
}

test('a DOM click checks the guard both before showing the mark and right before local authorization', async () => {
  const runner = chromePageDispatch()
  const f = fixture()

  assert.equal(await runner.run(f.click, f.plan, signal), 'unknown')
  assert.deepEqual(f.seen, ['guard', 'mark', 'guard', 'before-write', 'click'])
  assert.equal(await runner.run(f.click, f.plan, signal), 'not_dispatched')
  assert.deepEqual(f.seen, ['guard', 'mark', 'guard', 'before-write', 'click'])
  f.acknowledge(false)
  assert.equal(await runner.interrupt(), false)
  assert.equal(runner.busy(), true)
  f.acknowledge(true)
  assert.equal(await runner.interrupt(), true)
  assert.equal(runner.busy(), false)
})

test('a prepared draft cannot be sent by the extension without checking its text again', async () => {
  const f = fixture()
  const observation = {
    draft: { text: 'the checked draft' },
    pageClick: f.click,
  } as unknown as Observation

  assert.equal(
    await dispatchObservedPageClick(
      chromePageDispatch(),
      observation,
      { isAvailable: f.plan.allowed, pageWriteCheck: f.plan.check },
      { ...f.plan, mark: f.plan.mark },
      signal,
    ),
    'not_dispatched',
  )
  assert.deepEqual(f.seen, [])
})

test('a guard refusal at either boundary, native work in progress, or an unused approval cannot click', async () => {
  for (const gate of ['first', 'second', 'owner', 'ticket'] as const) {
    const runner = chromePageDispatch()
    const f = fixture()
    let calls = 0
    const plan = {
      ...f.plan,
      allowed: () => gate !== 'owner',
      check: async () => ++calls !== (gate === 'first' ? 1 : gate === 'second' ? 2 : -1),
      beforeWrite: async () => gate !== 'ticket',
    }

    assert.equal(await runner.run(f.click, plan, signal), 'not_dispatched')
    assert.equal(f.seen.includes('click'), false)
  }
})

test('manual takeover during the final guard response stops a queued click before authorization', async () => {
  const runner = chromePageDispatch()
  const f = fixture()
  let receive!: (answered: boolean) => void
  let checking!: () => void
  const checked = new Promise<void>((resolve) => {
    checking = resolve
  })
  let checks = 0
  const planned = runner.run(
    f.click,
    {
      ...f.plan,
      async check() {
        if (++checks === 1) return true

        return new Promise((resolve) => {
          receive = resolve
          checking()
        })
      },
    },
    signal,
  )

  await checked
  assert.equal(await runner.interrupt(), true)
  receive(true)
  assert.equal(await planned, 'not_dispatched')
  assert.deepEqual(f.seen, ['mark', 'stop'])
})
