import { expect, test } from 'bun:test'

import { planStatusApproval } from './adapter'
import { memoryLedger } from './test-ledger'

import type { Connection, RecordPlan } from '../plugins/contract'

const planId = '10000000-0000-4000-8000-000000000001'
const connectionId = '20000000-0000-4000-8000-000000000002'
const login = { teamId: 'team', userId: 'owner', sessionId: 'login' }
const turn = {
  teamId: 'team',
  userId: 'owner',
  botId: 'bot',
  sessionId: 'dm',
  execution: 'turn-1',
}
const raw = { planId }

async function fixture() {
  const state = { time: Date.UTC(2026, 0, 1), reads: 0, policy: 'policy-v1', turn: { ...turn } }
  const ledger = memoryLedger()
  const plan = {
    id: planId,
    revision: 'plan-v1',
    sessionId: 'dm',
    botId: 'bot',
    project: 'Example',
    state: 'active',
    steps: [
      { destination: connectionId, status: 'running', label: '', prompt: 'x', result: false },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    approvedAt: Date.UTC(2026, 0, 1),
    versions: ['permit-v1'],
  } as RecordPlan
  const connection: Connection = {
    id: connectionId,
    name: 'Example',
    target: { provider: 't3', project: 'example' },
    detail: '',
    grants: { bot: 'status' },
    actions: [],
    version: 'connection-v1',
    permits: { bot: 'permit-v1' },
  }
  const management = () => ({ ownerRevision: 'owner-v1', policyRevision: state.policy })
  const approval = planStatusApproval<string>({
    enabled: true,
    now: () => state.time,
    ledger,
    current: async (call) => ({
      ...state.turn,
      ...management(),
      call,
      args: raw,
      tool: 'plugin_status',
      root: true,
      origin: 'owner-private-app',
      individuallyRestricted: false,
      botName: 'Bot',
    }),
    manages: async () => management(),
    plan: async () => plan,
    connections: async () => [connection],
    read: async () => {
      state.reads++

      return plan
    },
  })
  const offer = await approval.offer('call-1')

  if (offer.kind !== 'ask') throw new Error('Expected a card')
  expect(await approval.decide(login, 'call-1', offer.waitId, 'sevenDays')).toBe(true)

  return { approval, ledger, state, id: offer.waitId }
}

test('a reserved call reads once, and its number never reads again', async () => {
  const { approval, state, id } = await fixture()

  expect(await approval.reserve('call-1', id)).toBe(true)
  expect(await approval.reserve('call-1', id)).toBe(false)
  const outcomes = await Promise.all([
    approval.execute(state.turn, 'call-1', 'call-1', raw),
    approval.execute(state.turn, 'call-1', 'call-1', raw),
  ])

  expect(outcomes.filter(({ kind }) => kind === 'status')).toHaveLength(1)
  expect(outcomes.filter(({ kind }) => kind === 'denied')).toHaveLength(1)
  expect(await approval.execute(state.turn, 'call-1', 'call-1', raw)).toEqual({ kind: 'denied' })
  expect(state.reads).toBe(1)
})

test('a call nothing was reserved for keeps the ordinary approval', async () => {
  const { approval, state, id } = await fixture()

  expect(await approval.reserve('call-1', id)).toBe(true)
  expect(await approval.execute(state.turn, 'call-2', 'call-2', raw)).toEqual({ kind: 'fallback' })
  const later = { ...state.turn, execution: 'turn-2' }

  expect(await approval.execute(later, 'call-1', 'call-1', raw)).toEqual({ kind: 'fallback' })
  expect(await approval.execute(later, undefined, '', raw)).toEqual({ kind: 'fallback' })
  expect(state.reads).toBe(0)
})

test('a reservation lapses after a minute and refuses other arguments', async () => {
  const { approval, state, id } = await fixture()

  expect(await approval.reserve('call-1', id)).toBe(true)
  for (const other of [undefined, {}, { planId: connectionId }])
    expect(await approval.execute(state.turn, 'call-1', 'call-1', other)).toEqual({
      kind: 'denied',
    })
  state.time += 60_000
  expect(await approval.execute(state.turn, 'call-1', 'call-1', raw)).toEqual({ kind: 'denied' })
  expect(await approval.reserve('call-2', id)).toBe(true)
  state.time += 59_999
  expect(await approval.execute(state.turn, 'call-2', 'call-2', raw)).toMatchObject({
    kind: 'status',
  })
})

test('a call that hides its number reads nothing and ends the consent', async () => {
  const { approval, state, id } = await fixture()

  expect(await approval.reserve('call-1', id)).toBe(true)
  expect(await approval.execute(state.turn, undefined, '', raw)).toEqual({ kind: 'denied' })
  expect(await approval.execute(state.turn, 'call-1', 'call-1', raw)).toEqual({ kind: 'denied' })
  expect(await approval.list(login, 'bot')).toEqual([])
  expect((await approval.offer('call-2')).kind).toBe('ask')
  expect(state.reads).toBe(0)
})

test('revoking, a stricter policy and a failed record stop a call already reserved', async () => {
  const revoked = await fixture()

  expect(await revoked.approval.reserve('call-1', revoked.id)).toBe(true)
  expect(await revoked.approval.revoke(login, 'bot', revoked.id)).toBe(true)
  expect(await revoked.approval.execute(revoked.state.turn, 'call-1', 'call-1', raw)).toEqual({
    kind: 'denied',
  })
  const stricter = await fixture()

  expect(await stricter.approval.reserve('call-1', stricter.id)).toBe(true)
  stricter.state.policy = 'policy-v2'
  expect(await stricter.approval.execute(stricter.state.turn, 'call-1', 'call-1', raw)).toEqual({
    kind: 'denied',
  })
  const failing = await fixture()

  failing.ledger.fail = true
  expect(await failing.approval.reserve('call-1', failing.id)).toBe(false)
  expect(await failing.approval.execute(failing.state.turn, 'call-1', 'call-1', raw)).toEqual({
    kind: 'denied',
  })
  expect(revoked.state.reads + stricter.state.reads + failing.state.reads).toBe(0)
})

test('an answer for this time only reserves nothing', async () => {
  const { approval, state, id } = await fixture()

  expect(await approval.revoke(login, 'bot', id)).toBe(true)
  const offer = await approval.offer('call-2')

  if (offer.kind !== 'ask') throw new Error('Expected a card')
  expect(await approval.decide(login, 'call-2', offer.waitId, 'once')).toBe(true)
  expect(await approval.reserve('call-2', offer.waitId)).toBe(false)
  expect(await approval.execute(state.turn, 'call-2', 'call-2', raw)).toEqual({ kind: 'fallback' })
})
