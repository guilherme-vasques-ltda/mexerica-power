import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CONTROL_IDLE_MS } from '../../../../src/mexerica/chrome-agent/contract.ts'

import { ChromeSession } from './sessions.ts'

import type {
  ChromeArguments,
  ChromeTool,
  PairResponse,
} from '../../../../src/mexerica/chrome-agent/contract.ts'

const clockStart = 100_000
const pairing: PairResponse = {
  version: 1,
  connectionId: 'connection',
  token: 'test',
  expiresAt: clockStart + 15 * 60_000,
  policy: {
    allowedOrigins: ['https://example.test'],
    blockedOrigins: [],
    allowLocalNetwork: false,
  },
}

function fixture() {
  const wakes: string[] = []
  const session = new ChromeSession(pairing, (_, tab) => wakes.push(tab))
  const controller = new AbortController()

  const command = <T extends ChromeTool>(
    tool: T,
    args: ChromeArguments[T],
    turn = 'one',
    id = 'conversation',
    gate = () => true,
  ) => session.command(tool, { session: id, turn, arguments: args }, controller.signal, gate)

  const accept = async () => {
    const poll = await session.poll(controller.signal)
    const received = poll?.command

    assert.ok(received)
    assert.equal(session.result({ ...received, ok: true }), true)

    return received
  }

  return { session, command, accept, wakes }
}

async function heartbeat(session: ChromeSession) {
  const pending = new AbortController()
  const poll = session.poll(pending.signal)

  pending.abort()
  await poll
}

test('hand-back succeeds after the usual idle deadline and renews the lease', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: clockStart })
  const { session, command, accept, wakes } = fixture()

  await heartbeat(session)
  const show = command('chrome_show', { tab: 'tab' })
  const first = await accept()

  assert.deepEqual(await show, { ok: true, data: undefined })
  for (
    let time = clockStart + 10_000;
    time <= clockStart + CONTROL_IDLE_MS + 10_000;
    time += 10_000
  ) {
    t.mock.timers.setTime(time)
    await heartbeat(session)
    session.prune()
  }
  assert.deepEqual(await command('chrome_list_tabs', {}, 'two'), {
    ok: false,
    code: 'FOCUS_REQUIRED',
  })
  assert.equal(
    session.event({ version: 1, type: 'hand-back', tab: 'tab', leaseId: first.leaseId }),
    true,
  )
  assert.deepEqual(wakes, ['tab'])
  const read = command('chrome_list_tabs', {}, 'two')
  const resumed = await accept()

  assert.equal(resumed.leaseId, first.leaseId)
  assert.equal((await read).ok, true)
})

test('gateway revocation stops a hand-back even before the pairing expires', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: clockStart })
  const { session, command, accept, wakes } = fixture()
  let allowed = true

  await heartbeat(session)
  const show = command('chrome_show', { tab: 'tab' }, 'one', 'conversation', () => allowed)
  const first = await accept()

  await show
  allowed = false
  assert.equal(
    session.event({ version: 1, type: 'hand-back', tab: 'tab', leaseId: first.leaseId }),
    false,
  )
  assert.deepEqual(wakes, [])
})

test('the next turn retains tab ownership and only another conversation gets PROFILE_BUSY', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: clockStart })
  const { session, command, accept } = fixture()

  await heartbeat(session)
  const first = command('chrome_list_tabs', {})
  const firstWire = await accept()

  assert.equal((await first).ok, true)
  assert.deepEqual(await command('chrome_list_tabs', {}, 'two', 'other'), {
    ok: false,
    code: 'PROFILE_BUSY',
  })
  const next = command('chrome_list_tabs', {}, 'two')
  const nextWire = await accept()

  assert.equal((await next).ok, true)
  assert.equal(nextWire.turn, 'two')
  assert.equal(nextWire.leaseId, firstWire.leaseId)
  assert.ok(nextWire.sequence > firstWire.sequence)
})
