// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { setImmediate as next } from 'node:timers/promises'
import { createHold, HOLD_MS } from './hold.ts'
import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'

import type { Hold } from './hold.ts'
import { isBarUpdate, isPanelRequest } from './host-wire.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

jumpClock()
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const grant: SkybergaGrant = {
  userId: 'u',
  deviceId: 'd',
  conversationId: 'chat',
  sessionId: 'session',
  generation: 1,
  mode: 'act',
}
const send = { kind: 'send', count: 1, what: 'message', to: 'Bia' } as const

function rig(ms = HOLD_MS, show = 5000) {
  const hold = createHold(
    { subscribe: () => () => {} },
    { checkpoint: async () => ({ grant, lookAgain: false }) },
    ms,
    show,
  )
  const begin = (signal = new AbortController().signal) => hold.wait(grant, send, signal)
  const acknowledge = ({ id, check }: Hold) => hold.shown(id, check)

  return { begin, acknowledge, ...hold }
}

test('the full three seconds start at first paint and need a new reply at the end', async () => {
  const r = rig()
  const seen: Hold[] = []
  let last = 0
  const off = r.subscribe((value) => {
    if (!value) return
    seen.push(value)
    if (seen.length === 1) return
    last = performance.now()
    r.acknowledge(value)
  })
  const result = r.begin()

  await sleep(75)
  const first = performance.now()

  r.acknowledge(seen[0]!)
  assert.deepEqual(await result, { grant, lookAgain: false })
  assert.ok(last - first >= 3000)
  assert.deepEqual([...new Set(seen.map((value) => value.seconds))], [3, 2, 1])
  assert.equal(new Set(seen.map((value) => value.id)).size, 1)
  assert.equal(new Set(seen.map((value) => value.check)).size, seen.length)
  assert.equal(r.current(), null)
  off()
})

test('no bar, no paint, a hung bar and a missing final answer are not user cancellations', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  t.mock.method(performance, 'now', () => Date.now())
  const r = rig(45, 80)

  assert.equal(await r.begin(), 'notice_unavailable')
  const seen: Hold[] = []
  const off = r.subscribe((value) => {
    if (value) seen.push(value)
  })

  const unpainted = r.begin()

  await next()
  t.mock.timers.tick(80)
  assert.equal(await unpainted, 'notice_unavailable')
  const late = r.begin()

  await next()
  const old = r.current()!

  r.acknowledge(old)
  t.mock.timers.tick(65)
  assert.equal(r.current()?.id, old.id)
  assert.notEqual(r.current()?.check, old.check)
  r.acknowledge(old)
  t.mock.timers.tick(535)
  assert.equal(await late, 'notice_unavailable')
  assert.ok(seen.length >= 3)
  off()
  const long = rig()

  long.subscribe((value) => {
    if (value && value.id !== old.id) long.shown(value.id, old.check)
  })
  const hung = long.begin()

  await next()
  long.acknowledge(long.current()!)
  t.mock.timers.tick(200)
  t.mock.timers.tick(400)
  assert.equal(await hung, 'notice_unavailable')
})

test('a pause between the window check and the queued countdown asks for a new look first', async () => {
  const hold = createHold(
    { subscribe: () => () => {} },
    { checkpoint: async () => ({ grant: { ...grant, generation: 2 }, lookAgain: true }) },
  )
  const seen: Hold[] = []

  hold.subscribe((value) => {
    if (!value) return
    seen.push(value)
    hold.cancel(value.id)
  })

  assert.equal(await hold.wait(grant, send, new AbortController().signal), 'interrupted')
  assert.deepEqual(seen, [])
})

test('only Cancel for this notice wins, even when the displayed second has changed', async () => {
  const r = rig(300)
  const off = r.subscribe(() => {})
  const old = r.begin()

  await sleep(10)
  const first = r.current()!

  r.cancel(first.id)
  assert.equal(await old, 'cancelled')
  const next = r.begin()

  await sleep(10)
  const second = r.current()!

  r.cancel(first.id)
  r.acknowledge(first)
  r.unavailable(first.id)
  assert.equal(r.current(), second)
  r.acknowledge(second)
  await sleep(225)
  assert.notEqual(r.current()?.check, second.check)
  r.cancel(second.id)
  assert.equal(await next, 'cancelled')
  off()
})

test('the bar wire accepts just the proof, not another action or body text', () => {
  const id = randomUUID()
  const check = randomUUID()
  const ending = { ...send, id, check, endsAt: Date.now() + HOLD_MS, seconds: 3 }
  const frame = {
    step: null,
    needs: null,
    hold: false,
    missed: false,
    job: null,
    notch: null,
    home: true,
    ending,
    halt: 'stopped',
    live: null,
    hearsStop: false,
  }
  const proof = { type: 'holdShown', id, check, x: 140, y: 80 }

  assert.equal(isBarUpdate(frame), true)
  assert.equal(isBarUpdate({ ...frame, missed: 'yes' }), false)
  assert.equal(isBarUpdate({ ...frame, halt: 'paused' }), false)
  assert.equal(isBarUpdate({ ...frame, live: 'needs' }), true)
  assert.equal(isBarUpdate({ ...frame, live: 'what was said' }), false)
  assert.equal(isBarUpdate({ ...frame, hearsStop: 'pare' }), false)
  const goal = { action: 'message', outcome: 'sent' }
  const job = { over: true, goals: [goal], yours: false }

  assert.equal(isBarUpdate({ ...frame, job }), true)
  for (const other of [
    { over: 'yes' },
    { yours: null },
    { goals: null },
    { goals: Array(21).fill(goal) },
    { goals: [{ ...goal, to: 'Bia' }] },
    { goals: [{ ...goal, action: 'type' }] },
    { goals: [{ ...goal, outcome: 'changed' }] },
    { text: 'a message' },
  ])
    assert.equal(isBarUpdate({ ...frame, job: { ...job, ...other } }), false)
  assert.equal(isPanelRequest(proof), true)
  assert.equal(isPanelRequest({ type: 'holdCancel', id }), true)
  assert.equal(isPanelRequest({ type: 'holdHidden', id }), true)
  for (const other of [
    { count: 0 },
    { count: 21 },
    { seconds: 4 },
    { seconds: 1.1 },
    { kind: 'keys' },
    { to: 'Bia\nOther' },
    { to: 'A\u202eB' },
    { to: ' '.repeat(5) },
    { what: 'draft' },
    { text: 'a message' },
    { check: 'old' },
  ])
    assert.equal(isBarUpdate({ ...frame, ending: { ...ending, ...other } }), false)
  for (const other of [
    { x: 0 },
    { y: -1 },
    { x: Infinity },
    { y: NaN },
    { check: 1 },
    { id: '' },
    { text: 'no' },
  ])
    assert.equal(isPanelRequest({ ...proof, ...other }), false)
  assert.equal(isPanelRequest({ type: 'holdCancel', id, check }), false)
})
