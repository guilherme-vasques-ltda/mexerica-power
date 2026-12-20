import { expect, test } from 'bun:test'

import { planStatusApproval } from './adapter'
import { MAX_CONSENT_USES } from './ledger'
import { memoryLedger } from './test-ledger'

import type { Connection, RecordPlan } from '../plugins/contract'

const DAY = 86_400_000
const planId = '10000000-0000-4000-8000-000000000001'
const connectionId = '20000000-0000-4000-8000-000000000002'
const person = { teamId: 'team', userId: 'owner', botId: 'bot', sessionId: 'dm' }
const login = { teamId: 'team', userId: 'owner', sessionId: 'login' }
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
const plan: RecordPlan = {
  id: planId,
  revision: 'plan-v1',
  sessionId: 'dm',
  botId: 'bot',
  project: 'Example',
  state: 'active',
  steps: [
    {
      destination: connectionId,
      status: 'running',
      label: 'Do not return this label',
      prompt: 'Do not return this prompt',
      result: true,
      remote: { id: 'work', status: 'running', summary: 'Do not return this result' },
    },
  ],
  createdAt: '2026-01-01T00:00:00.000Z',
  approvedAt: Date.UTC(2026, 0, 1),
  versions: ['permit-v1'],
}

function fixture(enabled = true) {
  const state = {
    time: Date.UTC(2026, 0, 1),
    reads: 0,
    revision: 'owner-v1',
    policy: 'policy-v1',
    individuallyRestricted: false,
    current: true,
    origin: 'owner-private-app',
    root: true,
    tool: 'plugin_status',
    input: { planId } as unknown,
    audience: { ...person },
    plan: structuredClone(plan),
    connection: structuredClone(connection),
    block: undefined as (() => Promise<void>) | undefined,
  }
  const ledger = memoryLedger()
  const adapter = planStatusApproval<string>({
    enabled,
    now: () => state.time,
    ledger,
    current: async (proof) => {
      if (proof.startsWith('unknown') || !state.current) return

      return {
        ...state.audience,
        tool: state.tool,
        root: state.root,
        origin: state.origin,
        args: state.input,
        execution: 'execution',
        call: proof,
        botName: 'Bot Exemplo',
        ownerRevision: state.revision,
        policyRevision: state.policy,
        individuallyRestricted: state.individuallyRestricted,
      }
    },
    plan: async () => state.plan,
    connections: async () => [state.connection],
    manages: async () => ({ ownerRevision: state.revision, policyRevision: state.policy }),
    read: async () => {
      state.reads++
      const snapshot = structuredClone(state.plan)

      await state.block?.()

      return snapshot
    },
  })
  const opened = async (proof = 'call-1') => {
    const offer = await adapter.offer(proof)

    if (offer.kind !== 'ask') throw new Error('Expected an eligible offer')

    return offer
  }

  return { adapter, ledger, state, opened }
}

test('disabled or unattested calls keep the ordinary approval and cannot start a read', async () => {
  for (const [enabled, proof] of [
    [false, 'call-1'],
    [true, 'unknown-call'],
  ] as const) {
    const { adapter, state } = fixture(enabled)

    expect(await adapter.offer(proof)).toEqual({ kind: 'fallback' })
    expect(await adapter.read(proof, { planId }, 'unknown')).toEqual({ kind: 'denied' })
    expect(state.reads).toBe(0)
  }
})

test('only the verified human can consume the wait, and one-off reads release only status', async () => {
  const { adapter, opened } = fixture()
  const { waitId } = await opened()

  expect(await adapter.decide({ ...login, cliToken: {} }, 'call-1', waitId, 'sevenDays')).toBe(
    false,
  )
  expect(await adapter.decide({ ...login, userId: 'other' }, 'call-1', waitId, 'once')).toBe(false)
  expect(await adapter.decide(login, 'call-1', waitId, 'once')).toBe(true)
  expect(await adapter.decide(login, 'call-1', waitId, 'sevenDays')).toBe(false)
  expect(await adapter.read('call-1', { planId }, waitId)).toEqual({
    kind: 'status',
    allow: 'allow_once',
    status: { planId, state: 'active', steps: [{ index: 0, status: 'running' }] },
  })
  expect(await adapter.read('call-1', { planId }, waitId)).toEqual({ kind: 'denied' })
  expect((await adapter.offer('call-2')).kind).toBe('ask')
})

test('a seven day choice applies to the same scope and expires at the exact instant', async () => {
  const { adapter, opened, state } = fixture()
  const { waitId } = await opened()
  const expiresAt = state.time + 7 * DAY

  expect(await adapter.decide(login, 'call-1', waitId, 'sevenDays')).toBe(true)
  expect(await adapter.read('call-1', { planId }, waitId)).toMatchObject({ kind: 'status' })
  state.time = expiresAt - 1
  expect(await adapter.offer('call-2')).toEqual({ kind: 'reuse', waitId })
  expect(await adapter.read('call-2', { planId }, waitId)).toMatchObject({ kind: 'status' })
  state.time = expiresAt
  expect(await adapter.read('call-3', { planId }, waitId)).toEqual({ kind: 'denied' })
  expect((await adapter.offer('call-3')).kind).toBe('ask')
})

test('rejects changed scope, out-of-scope arguments and a stricter policy without touching the reader', async () => {
  const { adapter, opened, state } = fixture()
  const { waitId } = await opened()

  expect(await adapter.decide(login, 'call-1', waitId, 'sevenDays')).toBe(true)
  for (const raw of [{}, { planId, query: 'other' }, { planId: connectionId }])
    expect(await adapter.read('call-1', raw, waitId)).toEqual({ kind: 'denied' })
  state.individuallyRestricted = true
  expect(await adapter.offer('call-1')).toEqual({ kind: 'fallback' })
  expect(await adapter.read('call-1', { planId }, waitId)).toEqual({ kind: 'denied' })
  state.individuallyRestricted = false
  state.revision = 'owner-v3'
  expect(await adapter.read('call-1', { planId }, waitId)).toEqual({ kind: 'denied' })
  state.revision = 'owner-v1'
  state.plan.steps[0]!.result = false
  expect(await adapter.read('call-1', { planId }, waitId)).toEqual({ kind: 'denied' })
  state.plan.steps[0]!.result = true
  state.connection.version = 'connection-v2'
  expect(await adapter.read('call-1', { planId }, waitId)).toEqual({ kind: 'denied' })
  expect(state.reads).toBe(0)
})

test('progress revisions keep the authorization, but a stale read cannot be released', async () => {
  const { adapter, state, opened } = fixture()

  state.plan.steps[0]!.status = 'queued'
  const { waitId } = await opened('queued')

  expect(await adapter.decide(login, 'queued', waitId, 'sevenDays')).toBe(true)
  expect(await adapter.read('queued', { planId }, waitId)).toMatchObject({
    status: { steps: [{ status: 'queued' }] },
  })
  state.plan.revision = 'progress-v2'
  state.plan.steps[0]!.status = 'running'
  expect(await adapter.offer('running')).toEqual({ kind: 'reuse', waitId })
  expect(await adapter.read('running', { planId }, waitId)).toMatchObject({
    status: { steps: [{ status: 'running' }] },
  })
  state.block = async () => {
    state.plan.revision = 'progress-v3'
  }
  expect(await adapter.read('racing', { planId }, waitId)).toEqual({ kind: 'denied' })
  const otherPlanId = '10000000-0000-4000-8000-000000000003'

  state.plan.id = otherPlanId
  state.input = { planId: otherPlanId }
  expect(await adapter.read('another-plan', { planId: otherPlanId }, waitId)).toEqual({
    kind: 'denied',
  })
  expect((await adapter.offer('another-plan')).kind).toBe('ask')
})

test('an exhausted authorization remains visible and can be renewed explicitly', async () => {
  const { adapter, opened, state } = fixture()
  const { waitId } = await opened()

  expect(await adapter.decide(login, 'call-1', waitId, 'sevenDays')).toBe(true)
  for (let count = 0; count < MAX_CONSENT_USES - 1; count++) {
    const result = await adapter.read(`repeat-${count}`, { planId }, waitId)

    expect(result.kind).toBe('status')
  }
  const entered = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()

  state.block = () => {
    entered.resolve()

    return resume.promise
  }
  const last = adapter.read('last', { planId }, waitId)

  await entered.promise
  expect(await adapter.decide(login, 'renew', waitId, 'sevenDays')).toBe(false)
  expect(await adapter.list(login, 'bot')).toMatchObject([{ id: waitId }])
  const renewed = await opened('renew')

  expect(await adapter.decide(login, 'renew', renewed.waitId, 'sevenDays')).toBe(true)
  resume.resolve()
  expect(await last).toEqual({ kind: 'denied' })
  expect(await adapter.list(login, 'bot')).toMatchObject([{ id: renewed.waitId }])
  expect(await adapter.read('renew', { planId }, renewed.waitId)).toMatchObject({ kind: 'status' })
  expect(await adapter.read('last', { planId }, renewed.waitId)).toEqual({ kind: 'denied' })
})

test('all origin and target facts must be attested and single-connection', async () => {
  const { adapter, state } = fixture()

  for (const origin of ['unattended', 'voice', 'delegated', 'terminal', 'full', 'unknown']) {
    state.origin = origin
    expect(await adapter.offer('call-1')).toEqual({ kind: 'fallback' })
  }
  state.origin = 'owner-private-app'
  state.root = false
  expect(await adapter.offer('call-1')).toEqual({ kind: 'fallback' })
  state.root = true
  state.tool = 'plugin_result'
  expect(await adapter.offer('call-1')).toEqual({ kind: 'fallback' })
  state.tool = 'plugin_status'
  state.input = {}
  expect(await adapter.offer('call-1')).toEqual({ kind: 'fallback' })
  state.input = { planId }
  state.plan.steps.push({ ...state.plan.steps[0]!, destination: 'local' })
  state.plan.versions.push('permit-v1')
  expect(await adapter.offer('call-1')).toEqual({ kind: 'fallback' })
})

test('a stale start loses the Mongo-style compare and swap when revocation commits first', async () => {
  const { adapter, ledger, opened, state } = fixture()
  const { waitId } = await opened()

  expect(await adapter.decide(login, 'call-1', waitId, 'sevenDays')).toBe(true)
  ledger.beforeReplace = async (before, after) => {
    if (after.uses.length === before.uses.length) return
    ledger.beforeReplace = undefined
    expect(await adapter.revoke(login, 'bot', waitId)).toBe(true)
  }
  expect(await adapter.read('call-1', { planId }, waitId)).toEqual({ kind: 'denied' })
  expect(state.reads).toBe(0)
})

test('only the active owner can list rules and a changed account binding invalidates a rule', async () => {
  const { adapter, opened, state } = fixture()
  const { waitId } = await opened()

  expect(await adapter.decide(login, 'call-1', waitId, 'sevenDays')).toBe(true)
  expect(await adapter.list(login, 'bot')).toMatchObject([{ id: waitId }])
  expect(await adapter.list({ ...login, teamId: 'other-team' }, 'bot')).toEqual([])
  expect(await adapter.list({ ...login, userId: 'other-person' }, 'bot')).toEqual([])
  expect(await adapter.list(login, 'other-bot')).toEqual([])
  state.audience.teamId = 'other-team'
  expect(await adapter.read('call-1', { planId }, waitId)).toEqual({ kind: 'denied' })
  state.audience.teamId = person.teamId
  state.connection.id = '20000000-0000-4000-8000-000000000003'
  expect(await adapter.list(login, 'bot')).toEqual([])
  expect(await adapter.read('call-1', { planId }, waitId)).toEqual({ kind: 'denied' })
})

test('revocation wins before start and prevents release of a read already started', async () => {
  const { adapter, opened, state } = fixture()
  const { waitId } = await opened()

  expect(await adapter.decide(login, 'call-1', waitId, 'sevenDays')).toBe(true)
  expect(await adapter.revoke({ ...login, teamId: 'other' }, 'bot', waitId)).toBe(false)
  state.block = async () => {
    expect(await adapter.revoke(login, 'bot', waitId)).toBe(true)
  }
  expect(await adapter.read('call-1', { planId }, waitId)).toEqual({ kind: 'denied' })
  expect(await adapter.read('call-2', { planId }, waitId)).toEqual({ kind: 'denied' })
  expect(state.reads).toBe(1)
})

test('parallel replays, cancelled waits and audit failures do not release data', async () => {
  const { adapter, ledger, opened, state } = fixture()
  const { waitId } = await opened()

  expect(await adapter.decide(login, 'call-1', waitId, 'sevenDays')).toBe(true)
  const outcomes = await Promise.all([
    adapter.read('call-1', { planId }, waitId),
    adapter.read('call-1', { planId }, waitId),
  ])

  expect(outcomes.filter(({ kind }) => kind === 'status')).toHaveLength(1)
  expect(outcomes.filter(({ kind }) => kind === 'denied')).toHaveLength(1)
  expect(state.reads).toBe(1)
  state.time += 7 * DAY
  const later = await opened('call-3')

  expect(await adapter.cancel('call-3', later.waitId)).toBe(true)
  expect(await adapter.decide(login, 'call-3', later.waitId, 'sevenDays')).toBe(false)
  ledger.fail = true
  expect(await adapter.offer('call-4')).toEqual({ kind: 'denied' })
  expect(await adapter.read('call-4', { planId }, waitId)).toEqual({ kind: 'denied' })
})

test('parallel consent creates at most one active rule for an identical scope', async () => {
  const { adapter, opened, state } = fixture()
  const first = await opened('waiting-first')
  const second = await opened('waiting-second')
  const answers = await Promise.all([
    adapter.decide(login, 'waiting-first', first.waitId, 'sevenDays'),
    adapter.decide(login, 'waiting-second', second.waitId, 'sevenDays'),
  ])

  expect(answers.filter(Boolean)).toHaveLength(1)
  expect(await adapter.list(login, 'bot')).toHaveLength(1)
  state.time += 7 * DAY
  const later = await opened('waiting-later')

  expect(await adapter.decide(login, 'waiting-later', later.waitId, 'sevenDays')).toBe(true)
  expect(await adapter.list(login, 'bot')).toMatchObject([{ id: later.waitId }])
})

test('an expired wait cannot create consent and a failed release audit returns no status', async () => {
  const { adapter, opened, ledger, state } = fixture()
  const expired = await opened('expired')

  state.time += 120_000
  expect(await adapter.decide(login, 'expired', expired.waitId, 'sevenDays')).toBe(false)
  const other = await opened('current')

  expect(await adapter.decide(login, 'current', other.waitId, 'once')).toBe(true)
  state.block = async () => {
    ledger.fail = true
  }
  expect(await adapter.read('current', { planId }, other.waitId)).toEqual({ kind: 'denied' })
  expect(state.reads).toBe(1)
})
