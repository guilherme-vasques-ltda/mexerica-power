import assert from 'node:assert/strict'
import test from 'node:test'

import { offeredComputerWait } from '../../components/agent/panel/computerWaitOffer.ts'
import { syncQueued } from '../../components/agent/panel/queuedAutoSend.ts'

import { announcesComputerWait, computerWaitOffer, localDeadline } from './contract.ts'
import { remainingLabel, tickMs } from './countdown.ts'
import { computerWaitFields, declineComputerWaitOffer, pickedOfflineAgent } from './sendFields.ts'

import type { Tab } from '../../components/agent/panel/model.ts'
import type { RuntimeInstance } from '../../types/runtime.ts'

const HOUR = 60 * 60_000

const V3 = {
  version: 3,
  maxWaitSeconds: 86_400,
  cancel: true,
  prepareDraft: true,
  firstMessage: true,
  attachments: true,
  promote: true,
  offer: true,
}

test('only a server announcing version 3 holds sends for an offline computer', () => {
  assert.equal(announcesComputerWait({ computerWait: V3 }), true)
  for (const body of [
    undefined,
    null,
    {},
    { computerWait: true },
    { computerWait: { version: 1 } },
    // Version 2 kept no order across replicas and could send twice after a lost ack.
    { computerWait: { version: 2, maxWaitSeconds: 86_400, cancel: true, prepareDraft: true } },
    { computerWait: { ...V3, promote: false } },
    { computerWait: { ...V3, maxWaitSeconds: 3_600 } },
  ])
    assert.equal(announcesComputerWait(body), false)
})

test('the offer mid-send is read only from its own refusal', () => {
  const details = {
    reason: 'computer_offline',
    runtimeId: 'local_x',
    computerName: 'Mac',
    maxWaitSeconds: 86_400,
    accepted: false,
  }

  assert.deepEqual(computerWaitOffer({ error: { code: 'computer_wait_available', details } }), {
    reason: 'computer_offline',
    runtimeId: 'local_x',
    computerName: 'Mac',
    maxWaitSeconds: 86_400,
  })
  assert.equal(computerWaitOffer({ error: { code: 'computer_offline', details } }), null)
  // Anything that says it was accepted, or another length, is not this offer.
  assert.equal(
    computerWaitOffer({ code: 'computer_wait_available', details: { ...details, accepted: true } }),
    null,
  )
  assert.equal(
    computerWaitOffer({
      code: 'computer_wait_available',
      details: { ...details, maxWaitSeconds: 60 },
    }),
    null,
  )
})

test('an ordinary send asks about an offline computer only when it starts a turn on one', () => {
  const local = { runtimeId: 'local_abc', sessionId: 's1' }

  assert.deepEqual(computerWaitFields('m1', local, 'held', true), {
    computerWait: { intentId: 'wait-m1' },
  })
  assert.deepEqual(computerWaitFields('m1', local, 'turn', true), { offlineComputerPolicy: 'ask' })
  assert.deepEqual(computerWaitFields('m1', local, 'side', true), {})
  assert.deepEqual(computerWaitFields('m1', local, 'turn', false), {})
  assert.deepEqual(computerWaitFields('m1', { runtimeId: 'cloud_1' }, 'turn', true), {})
  // "Try sending normally" skips the question once, for that conversation only.
  declineComputerWaitOffer('s1')
  assert.deepEqual(computerWaitFields('m2', local, 'turn', true), {})
  assert.deepEqual(computerWaitFields('m3', local, 'turn', true), { offlineComputerPolicy: 'ask' })
})

test('a send refused with the offer leaves the transcript and waits for its sender', () => {
  const user = {
    id: 'm1',
    role: 'user',
    parts: [{ type: 'text', text: 'oi' }],
    metadata: { mentions: [{ userId: 'u2', name: 'Ana' }] },
  }
  const tab = {
    id: 't',
    sessionId: 's',
    messages: [user],
    streaming: true,
    streamId: 'st',
  } as unknown as Tab
  const offer = { reason: 'computer_offline', computerName: 'Mac', maxWaitSeconds: 86_400 }
  const next = offeredComputerWait(
    tab,
    { id: 'm1', text: 'oi', filePaths: ['/Users/me/a.txt'] },
    { type: 'computer-wait-offer', offer },
  )

  assert.equal(next.streaming, false)
  assert.equal(next.streamId, null)
  assert.deepEqual(next.messages, [])
  assert.deepEqual(next.computerWaitOffer, {
    text: 'oi',
    filePaths: ['/Users/me/a.txt'],
    mentions: [{ userId: 'u2', name: 'Ana' }],
    offer,
  })
  // A malformed offer is a plain refusal: the message stays where it was.
  const plain = offeredComputerWait(tab, undefined, { type: 'computer-wait-offer', message: 'x' })

  assert.equal(plain.computerWaitOffer, undefined)
  assert.equal(plain.messages.length, 1)
})

test('an ordinary message waiting for its offline computer says since when', () => {
  const tab = { id: 't', sessionId: 's', messages: [], queued: [] } as unknown as Tab
  const synced = syncQueued(tab, [
    { id: 'm1', mine: true, text: 'a', offlineSince: '2026-12-15T10:00:00.000Z' },
    { id: 'm2', mine: true, text: 'b' },
  ])
  const [waiting, plain] = synced.queued ?? []

  assert.equal(waiting?.offlineSince, '2026-12-15T10:00:00.000Z')
  assert.equal(plain?.offlineSince, undefined)
  // Once held, it is no longer offered: the server lists its wait instead.
  const held = syncQueued(synced, [
    {
      id: 'm1',
      mine: true,
      text: 'a',
      computerWait: { waitId: 'w', expiresAt: '2026-12-16T10:00:00.000Z' },
    },
  ])

  assert.equal(held.queued?.[0]?.offlineSince, undefined)
  assert.equal(held.queued?.[0]?.computerWait?.waitId, 'w')
})

test('the countdown follows the server clock, not this computer’s', () => {
  const now = Date.parse('2026-12-15T12:00:00.000Z')
  const expiresAt = '2026-12-16T12:00:00.000Z'

  // This computer runs five minutes fast: the deadline moves five minutes later on its clock.
  assert.equal(
    localDeadline(expiresAt, '2026-12-15T11:55:00.000Z', now),
    Date.parse(expiresAt) + 5 * 60_000,
  )
  assert.equal(localDeadline(expiresAt, undefined, now), Date.parse(expiresAt))
  assert.equal(localDeadline(expiresAt, 'not a date', now), Date.parse(expiresAt))
})

test('time left reads in hours, then minutes, then seconds, and never below zero', () => {
  assert.equal(remainingLabel(23 * HOUR + 42 * 60_000), '23h 42min')
  assert.equal(remainingLabel(42 * 60_000 + 15_000), '42min 15s')
  assert.equal(remainingLabel(45_000), '45s')
  assert.equal(remainingLabel(-1), '0s')
  assert.equal(tickMs(2 * HOUR), 30_000)
  assert.equal(tickMs(30 * 60_000), 1_000)
})

test('a held send in the server queue keeps its deadline on this computer’s clock', () => {
  const tab = { id: 't', sessionId: 's', messages: [], queued: [] } as unknown as Tab
  const synced = syncQueued(
    tab,
    [
      {
        id: 'm1',
        mine: true,
        text: 'Revise as alterações',
        computerWait: { waitId: 'w1', expiresAt: '2026-12-16T12:00:00.000Z', runtimeLabel: 'Mac' },
      },
      { id: 'm2', mine: true, text: 'next' },
    ],
    undefined,
    undefined,
    new Date(Date.now() - 60_000).toISOString(),
  )
  const [held, plain] = synced.queued ?? []

  assert.equal(held?.computerWait?.waitId, 'w1')
  assert.equal(held?.computerWait?.runtimeLabel, 'Mac')
  // The server's clock was a minute behind, so the deadline is a minute later here.
  const shift =
    Date.parse(held?.computerWait?.expiresAt ?? '') - Date.parse('2026-12-16T12:00:00.000Z')

  assert.ok(Math.abs(shift - 60_000) < 5_000)
  assert.equal(plain?.computerWait, undefined)
})

const agent = (id: string, local: Record<string, boolean>) =>
  ({ id, status: 'active', local }) as unknown as RuntimeInstance

test('a new task keeps its picked agent while only its computer is offline, when sends can wait', () => {
  const away = agent('local_u_d', { online: false })
  const out = agent('local_u_e', { online: false, signedIn: false })
  const box = agent('box_1', { online: false })
  const agents = [away, out, box]

  assert.equal(pickedOfflineAgent(agents, 'local_u_d', true), away)
  // An older server cannot hold it: the nearest usable agent is chosen, as before.
  assert.equal(pickedOfflineAgent(agents, 'local_u_d', false), undefined)
  // Signed out is not a wait: it needs the person.
  assert.equal(pickedOfflineAgent(agents, 'local_u_e', true), undefined)
  assert.equal(pickedOfflineAgent(agents, 'box_1', true), undefined)
  assert.equal(
    pickedOfflineAgent([agent('local_u_d', { online: true })], 'local_u_d', true),
    undefined,
  )
  assert.equal(pickedOfflineAgent(agents, undefined, true), undefined)
})
