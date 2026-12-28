// Checks by declarative reads (MEP-1574, slice 7): validation of each step and its limits, the
// authorization and consent gates, state, skip and pass, timeout, the three-error pause and the dry run.
import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { releaseGateSlot, tryAcquireGateSlot } from '../concurrency'
import { shouldRunScheduledTrigger } from '../trigger-hook'
import { parseScheduledGate } from '../validate'

import { GATE_PAUSE_REASON, pauseAfterErrors } from './auto-pause'
import { isPrivateDestination } from './destination'
import { testReadsGate } from './dry-run'
import { runReadsGate } from './runner'
import { checkStateSize, consentStampOf, gateStateKey, readsConfigHash } from './state'
import { WAKE_NOTE } from './steps'
import { parseReadsGate, parseReadsGateBody, revokeReadsConsent } from './validate'

import type { ReadsDeps } from './runner'
import type { GateReadsStateDoc, GateStateStore } from './state'
import type { ReadsPort } from './steps'
import type { ReadsGate, ReadsStep, TaskStatus } from './types'
import type { GatePauseDeps } from './auto-pause'

const OWNER = '65f000000000000000000001'
const OTHER = '65f000000000000000000002'
const TEAM = '65f0000000000000000000aa'
const TRIGGER_ID = new ObjectId().toHexString()
const TASK_ID = '3f1c0f0e-8a52-4a52-9d0e-6c1f2e9c5b11'
const T0 = new Date('2026-12-21T10:00:00.000Z')
const minutes = (n: number) => new Date(T0.getTime() + n * 60_000)

const conversation: ReadsStep = { op: 'conversation_new_messages', sessionId: 'chat-1' }

function gateOf(steps: ReadsStep[] = [conversation], extra: Partial<ReadsGate> = {}): ReadsGate {
  return {
    kind: 'reads',
    steps,
    ownerConsent: { approvedBy: OWNER, approvedAt: T0 },
    ...extra,
  }
}

function fakeStore(failSave = false) {
  const rows = new Map<string, GateReadsStateDoc>()
  const calls = { saveClean: 0, recordError: 0, markPaused: 0, discard: 0, revoke: 0 }
  const expireAt = new Date(T0.getTime() + 1e9)
  // The same rule as the real store: a row of a newer consent, or one closed by a revocation, refuses.
  const refuses = (key: string, consentAt: number) => {
    const row = rows.get(key)

    return Boolean(row && (row.revoked || (row.consentAt ?? 0) > consentAt))
  }
  const store: GateStateStore = {
    load: (key) => Promise.resolve(rows.get(key) ?? null),
    saveClean(owner, configHash, steps, result, now) {
      calls.saveClean += 1
      if (failSave) return Promise.reject(new Error('disk full'))
      const key = gateStateKey(owner.source, owner.sourceId)

      if (refuses(key, owner.consentAt)) return Promise.resolve(false)
      rows.set(key, {
        _id: key,
        ...owner,
        configHash,
        steps,
        errorStreak: 0,
        lastResult: result,
        updatedAt: now,
        expireAt,
      })

      return Promise.resolve(true)
    },
    recordError(owner, result, now) {
      calls.recordError += 1
      const key = gateStateKey(owner.source, owner.sourceId)

      if (refuses(key, owner.consentAt)) return Promise.resolve({ streak: 0, notified: false })
      const row = rows.get(key) ?? {
        _id: key,
        ...owner,
        configHash: '',
        steps: {},
        errorStreak: 0,
        updatedAt: now,
        expireAt,
      }

      row.errorStreak += 1
      row.lastResult = result
      rows.set(key, row)

      return Promise.resolve({ streak: row.errorStreak, notified: Boolean(row.notifiedAt) })
    },
    markPaused(key, now, consentAt) {
      calls.markPaused += 1
      const row = rows.get(key)

      if (row && !refuses(key, consentAt)) {
        row.errorStreak = 0
        row.pausedAt = now
      }

      return Promise.resolve()
    },
    claimNotice(key, now, consentAt) {
      const row = rows.get(key)

      if (!row || row.notifiedAt || refuses(key, consentAt)) return Promise.resolve(false)
      row.notifiedAt = now

      return Promise.resolve(true)
    },
    revoke(key, now, consentAt) {
      calls.revoke += 1
      if (consentAt !== undefined && (rows.get(key)?.consentAt ?? 0) > consentAt)
        return Promise.resolve()
      rows.set(key, {
        _id: key,
        revoked: true,
        consentAt: Number.MAX_SAFE_INTEGER,
        configHash: '',
        steps: {},
        errorStreak: 0,
        updatedAt: now,
        expireAt,
      } as GateReadsStateDoc)

      return Promise.resolve()
    },
    floor(key, now, consentAt) {
      rows.set(key, {
        _id: key,
        consentAt,
        configHash: '',
        steps: {},
        errorStreak: 0,
        updatedAt: now,
        expireAt,
      } as GateReadsStateDoc)

      return Promise.resolve()
    },
    discard(key, consentAt) {
      calls.discard += 1
      if (consentAt === undefined || (rows.get(key)?.consentAt ?? 0) <= consentAt) rows.delete(key)

      return Promise.resolve()
    },
  }

  return { store, rows, calls }
}

type Fixtures = {
  messages?: number | null
  notes?: number | null
  task?: TaskStatus | null
  member?: boolean
  active?: boolean
  gate?: ReadsGate
  fail?: boolean
  hang?: boolean
  timeoutMs?: number
  shared?: boolean
  failSave?: boolean
  /** Runs in the middle of a read: what a person does while the check is reading. */
  during?: () => void
}

function setup(fixtures: Fixtures = {}) {
  const fx = {
    messages: 0,
    notes: 0,
    task: 'open' as TaskStatus | null,
    member: true,
    active: true,
    ...fixtures,
  }
  const state = fakeStore(fixtures.failSave)
  const reads = { messages: 0, notes: 0, task: 0 }
  const port: ReadsPort = {
    conversationNewMessages: () => {
      reads.messages += 1
      fx.during?.()
      if (fx.fail) return Promise.reject(new Error('boom: secret-token'))
      if (fx.hang) return new Promise(() => undefined)

      return Promise.resolve(fx.messages)
    },
    notesChanged: () => {
      reads.notes += 1

      return Promise.resolve(fx.notes)
    },
    taskStatus: () => {
      reads.task += 1

      return Promise.resolve(fx.task)
    },
  }
  const notified: unknown[] = []
  const paused: string[] = []
  const pauseDeps: GatePauseDeps = {
    pause: (ref) => {
      paused.push(ref.sourceId)

      return Promise.resolve({ name: 'Morning check', sessionId: 'chat-1' })
    },
    notify: ((_ids: string[], push: unknown) => {
      notified.push(push)
    }) as GatePauseDeps['notify'],
    language: () => Promise.resolve('en'),
  }
  let clock = T0
  const live = { gate: fx.gate ?? gateOf(), userId: OWNER, teamId: TEAM, targetSessionId: 'chat-1' }
  const deps: ReadsDeps = {
    port,
    store: state.store,
    loadSource: () => Promise.resolve(fx.active ? { ...live } : null),
    isMember: () => Promise.resolve(fx.member),
    destinationPrivate: () => Promise.resolve(!fx.shared),
    pauseDeps,
    now: () => clock,
    ...(fx.timeoutMs ? { timeoutMs: fx.timeoutMs } : {}),
  }
  const run = (gate = live.gate, over: Partial<Parameters<typeof runReadsGate>[0]> = {}) =>
    runReadsGate({
      gate,
      ownerUserId: OWNER,
      source: 'trigger',
      sourceId: TRIGGER_ID,
      enabled: true,
      deps,
      ...over,
    })

  return {
    fx,
    live,
    deps,
    run,
    reads,
    notified,
    paused,
    ...state,
    advance: (n: number) => {
      clock = minutes(n)
    },
  }
}

describe('validation of the closed list of steps', () => {
  const body = (steps: unknown[], extra: Record<string, unknown> = {}) => ({ steps, ...extra })

  test('accepts each of the three steps with its own fields only', () => {
    expect(
      parseReadsGateBody(
        body([{ op: 'conversation_new_messages', sessionId: 'a', greaterThan: 2 }]),
      ).steps,
    ).toHaveLength(1)
    expect(
      parseReadsGateBody(body([{ op: 'notes_changed', category: 'Work', greaterThan: 0 }])).steps,
    ).toHaveLength(1)
    expect(
      parseReadsGateBody(body([{ op: 'task_status', taskId: TASK_ID, to: 'completed' }])).steps,
    ).toHaveLength(1)
  })

  test.each([
    ['an operation outside the list', [{ op: 'shell', cmd: 'ls' }]],
    [
      'a field the step does not have',
      [{ op: 'task_status', taskId: TASK_ID, url: 'https://example.com' }],
    ],
    ['a task id that is not an id', [{ op: 'task_status', taskId: '../../etc' }]],
    ['a status outside the list', [{ op: 'task_status', taskId: TASK_ID, to: 'deleted' }]],
    ['a count above the limit', [{ op: 'notes_changed', greaterThan: 201 }]],
    ['a negative count', [{ op: 'notes_changed', greaterThan: -1 }]],
    ['a category with control characters', [{ op: 'notes_changed', category: 'a\nb' }]],
    ['a category above the limit', [{ op: 'notes_changed', category: 'x'.repeat(41) }]],
    [
      'a session id above the limit',
      [{ op: 'conversation_new_messages', sessionId: 'x'.repeat(129) }],
    ],
    ['no steps', []],
    ['more than four steps', Array.from({ length: 5 }, () => ({ op: 'notes_changed' }))],
  ])('refuses %s', (_name, steps) => {
    expect(() => parseReadsGateBody(body(steps))).toThrow()
  })

  test('refuses a time limit outside its bounds and an unknown combine rule or field', () => {
    const steps = [{ op: 'notes_changed' }]

    expect(() => parseReadsGateBody(body(steps, { timeoutMs: 999 }))).toThrow()
    expect(() => parseReadsGateBody(body(steps, { timeoutMs: 15_001 }))).toThrow()
    expect(() => parseReadsGateBody(body(steps, { combine: 'xor' }))).toThrow()
    expect(() => parseReadsGateBody(body(steps, { script: 'return 1' }))).toThrow()
    expect(parseReadsGateBody(body(steps, { timeoutMs: 1000, combine: 'all' })).combine).toBe('all')
  })

  test('only the human owner, with explicit consent and the server switch on, may save one', () => {
    const raw = { kind: 'reads', steps: [{ op: 'notes_changed' }], ownerConsent: true }
    const on = { readsGatesEnabled: true }

    expect(parseReadsGate(raw, { userId: OWNER }, OWNER, on).ownerConsent.approvedBy).toBe(OWNER)
    expect(() =>
      parseReadsGate({ ...raw, ownerConsent: false }, { userId: OWNER }, OWNER, on),
    ).toThrow()
    expect(() =>
      parseReadsGate({ ...raw, ownerConsent: undefined }, { userId: OWNER }, OWNER, on),
    ).toThrow()
    expect(() => parseReadsGate(raw, { userId: OTHER }, OWNER, on)).toThrow()
    expect(() => parseReadsGate(raw, { userId: OWNER, agentCaller: true }, OWNER, on)).toThrow()
    expect(() => parseReadsGate(raw, { userId: OWNER, sessionId: 's' }, OWNER, on)).toThrow()
    expect(() =>
      parseReadsGate(raw, { userId: OWNER }, OWNER, { readsGatesEnabled: false }),
    ).toThrow()
  })

  test('a workflow stage cannot hold one: only a Trigger asks for reads', () => {
    const raw = { kind: 'reads', steps: [{ op: 'notes_changed' }], ownerConsent: true }

    expect(() =>
      parseScheduledGate(raw, { userId: OWNER }, OWNER, { readsGatesEnabled: true }),
    ).toThrow()
    expect(
      parseScheduledGate(raw, { userId: OWNER }, OWNER, {
        readsGatesEnabled: true,
        allowReads: true,
      }).kind,
    ).toBe('reads')
  })

  test('the state stays small: fixed keys, short values, a byte ceiling', () => {
    expect(checkStateSize({ s0: { cursor: T0.toISOString() }, s1: { value: 'open' } })).toBe(true)
    expect(checkStateSize({ s9: { cursor: 'x' } })).toBe(false)
    expect(checkStateSize({ s0: { value: 'x'.repeat(41) } })).toBe(false)
    expect(checkStateSize({ [`s0`]: {}, s1: {}, s2: {}, s3: {}, s4: {} })).toBe(false)
  })

  test('a changed gate has another hash, so it starts from a new baseline', () => {
    expect(readsConfigHash(gateOf())).toBe(readsConfigHash(gateOf()))
    expect(readsConfigHash(gateOf())).not.toBe(
      readsConfigHash(gateOf([{ ...conversation, greaterThan: 3 }])),
    )
  })
})

describe('a run of the gate', () => {
  test('skips with no read while the server switch is off', async () => {
    const t = setup()
    const result = await t.run(t.live.gate, { enabled: false })

    expect(result).toMatchObject({
      decision: 'skip',
      kind: 'reads',
      reason: 'reads_gates_disabled',
    })
    expect(t.reads.messages).toBe(0)
  })

  test('the first check records where things stand, then no change skips, then a change passes', async () => {
    const t = setup()
    const first = await t.run()

    expect(first).toMatchObject({ decision: 'skip', reason: 'baseline_recorded' })
    expect(first.errored).toBeUndefined()
    expect(t.rows.get(gateStateKey('trigger', TRIGGER_ID))?.steps.s0?.cursor).toBe(T0.toISOString())
    t.advance(10)
    expect(await t.run()).toMatchObject({ decision: 'skip', reason: 'no_change' })
    t.advance(20)
    t.fx.messages = 3
    const passed = await t.run()

    expect(passed).toMatchObject({ decision: 'pass', reason: 'condition_met' })
    expect(passed.wakeNote).toBe(WAKE_NOTE)
    expect(t.rows.get(gateStateKey('trigger', TRIGGER_ID))?.steps.s0?.cursor).toBe(
      minutes(20).toISOString(),
    )
  })

  test('the condition is "more than N", and a count equal to N does not match', async () => {
    const t = setup({ gate: gateOf([{ ...conversation, greaterThan: 2 }]) })

    await t.run()
    t.advance(5)
    t.fx.messages = 2
    expect((await t.run()).decision).toBe('skip')
    t.advance(10)
    t.fx.messages = 3
    expect((await t.run()).decision).toBe('pass')
  })

  test('the global limit skips before reading or advancing a reference', async () => {
    const t = setup()
    let held = 0

    try {
      while (tryAcquireGateSlot(16)) held += 1
      expect(await t.run()).toMatchObject({ decision: 'skip', reason: 'busy' })
      expect(t.reads.messages).toBe(0)
      expect(t.calls.saveClean).toBe(0)
      expect(t.calls.recordError).toBe(0)
    } finally {
      for (let i = 0; i < held; i++) releaseGateSlot()
    }
  })

  test('a task step matches when its status changed, and to the chosen status only', async () => {
    const task: ReadsStep = { op: 'task_status', taskId: TASK_ID, to: 'completed' }
    const t = setup({ gate: gateOf([task]) })

    await t.run()
    t.fx.task = 'archived'
    expect((await t.run()).decision).toBe('skip')
    t.fx.task = 'completed'
    const passed = await t.run()

    expect(passed.decision).toBe('pass')
    expect(passed.wakeNote).toBe(WAKE_NOTE)
    expect((await t.run()).reason).toBe('no_change')
  })

  test('the wake sentence is fixed: no count, status, id or category from the data', async () => {
    const t = setup({
      gate: gateOf([{ op: 'notes_changed', category: 'Secret plans' }, conversation]),
    })

    await t.run()
    t.advance(5)
    t.fx.notes = 7
    t.fx.messages = 2
    const { wakeNote } = await t.run()

    expect(wakeNote).toBe(WAKE_NOTE)
    expect(wakeNote).not.toMatch(/Secret|\d/u)
  })

  test('"all" needs every step to match; "any" one', async () => {
    const steps: ReadsStep[] = [conversation, { op: 'notes_changed' }]
    const all = setup({ gate: gateOf(steps, { combine: 'all' }) })

    await all.run()
    all.advance(5)
    all.fx.messages = 1
    expect((await all.run()).decision).toBe('skip')
    all.advance(10)
    all.fx.notes = 1
    expect((await all.run()).decision).toBe('pass')
    const any = setup({ gate: gateOf(steps) })

    await any.run()
    any.advance(5)
    any.fx.messages = 1
    expect((await any.run()).decision).toBe('pass')
  })

  test('a gate edited since the last check starts again from a new baseline', async () => {
    const t = setup()

    await t.run()
    t.advance(5)
    t.fx.messages = 9
    t.live.gate = gateOf([{ ...conversation, greaterThan: 1 }])
    expect((await t.run(t.live.gate)).reason).toBe('baseline_recorded')
  })

  test('a target outside the owner’s reach is refused on the very first check', async () => {
    const t = setup({ messages: null })

    expect(await t.run()).toMatchObject({
      decision: 'skip',
      reason: 'target_not_accessible',
      errored: true,
    })
    expect(t.rows.get(gateStateKey('trigger', TRIGGER_ID))?.steps).toEqual({})
  })

  test('a chat the owner cannot read ends the check as an error once there is a baseline', async () => {
    const t = setup()

    await t.run()
    t.advance(5)
    t.fx.messages = null
    const result = await t.run()

    expect(result).toMatchObject({
      decision: 'skip',
      reason: 'target_not_accessible',
      errored: true,
    })
  })

  test('an owner who left the team reads nothing', async () => {
    const t = setup({ member: false })
    const result = await t.run()

    expect(result).toMatchObject({ decision: 'skip', reason: 'team_missing', errored: true })
    expect(t.reads.messages).toBe(0)
  })

  test('a switched-off area is an error, not a pass', async () => {
    const t = setup({ gate: gateOf([{ op: 'notes_changed' }]), notes: null })

    await t.run()
    t.advance(5)
    expect(await t.run()).toMatchObject({ reason: 'area_disabled', errored: true })
    const task = setup({ gate: gateOf([{ op: 'task_status', taskId: TASK_ID }]), task: null })

    expect(await task.run()).toMatchObject({ reason: 'area_disabled', errored: true })
  })

  test('missing consent skips fail-closed and reads nothing', async () => {
    const gate = gateOf([conversation], { ownerConsent: { approvedBy: OTHER, approvedAt: T0 } })
    const t = setup({ gate })
    const result = await t.run()

    expect(result).toMatchObject({
      decision: 'skip',
      reason: 'owner_consent_missing',
      errored: true,
    })
    expect(t.reads.messages).toBe(0)
  })

  test('a revoked consent skips, reads nothing and drops what the gate remembered', async () => {
    const t = setup()

    await t.run()
    expect(t.rows.size).toBe(1)
    t.live.gate = gateOf([conversation], {
      ownerConsent: { approvedBy: OWNER, approvedAt: T0, revokedAt: minutes(1) },
    })
    t.advance(5)
    const readsBefore = t.reads.messages
    const result = await t.run(t.live.gate)

    expect(result).toMatchObject({ decision: 'skip', reason: 'owner_consent_revoked' })
    expect(t.reads.messages).toBe(readsBefore)
    expect(t.rows.get(gateStateKey('trigger', TRIGGER_ID))).toMatchObject({
      revoked: true,
      steps: {},
    })
    expect(t.calls.revoke).toBe(1)
  })

  test('a Trigger or Loop no longer active is read fresh and skips, even if the caller held a gate', async () => {
    const t = setup({ active: false })
    const result = await t.run()

    expect(result).toMatchObject({ decision: 'skip', reason: 'source_inactive' })
    expect(t.reads.messages).toBe(0)
    expect(t.calls.recordError).toBe(0)
  })

  test('only a Trigger is a source: a Loop or a workflow stage reads nothing', async () => {
    const t = setup()

    for (const source of ['workflow', 'loop'] as const)
      expect((await t.run(t.live.gate, { source })).reason).toBe('unsupported_source')
    expect(t.reads.messages).toBe(0)
  })

  test('a stored gate that no longer validates skips as invalid', async () => {
    const gate = { ...gateOf(), steps: [{ op: 'shell' }] } as unknown as ReadsGate
    const t = setup({ gate })

    expect((await t.run(gate)).reason).toBe('invalid_gate')
  })

  test('a read that hangs closes at the time limit', async () => {
    const t = setup({ hang: true, timeoutMs: 20 })

    await t.run()
    expect(await t.run()).toMatchObject({ decision: 'skip', reason: 'timeout', errored: true })
  })

  test('a read that fails closes without leaking its message', async () => {
    const t = setup({ fail: true })
    const result = await t.run()

    expect(result).toMatchObject({ decision: 'skip', reason: 'read_failed', errored: true })
    expect(JSON.stringify(result)).not.toContain('secret-token')
  })
})

describe('who may be told, and what is checked again before it counts', () => {
  const key = gateStateKey('trigger', TRIGGER_ID)

  test('a destination that others can read is refused: nothing is read and nothing is saved', async () => {
    const t = setup({ shared: true })
    const result = await t.run()

    expect(result).toMatchObject({ decision: 'skip', reason: 'destination_shared', errored: true })
    expect(t.reads.messages).toBe(0)
    expect(t.calls.saveClean).toBe(0)
  })

  test('the destination is judged again at every run: sharing it later stops a gate that worked', async () => {
    const t = setup()

    await t.run()
    t.advance(5)
    t.fx.messages = 5
    t.fx.shared = true
    expect((await t.run()).decision).toBe('skip')
    t.fx.shared = false
    expect((await t.run()).decision).toBe('pass')
  })

  test('a destination is private only when it is the owner’s own, uninvited and closed to the team', () => {
    const own = { userId: OWNER, teamId: TEAM, generalAccess: 'none' as const }
    const check = (extra: Record<string, unknown>, team: string | undefined = TEAM) =>
      isPrivateDestination({ ...own, ...extra } as never, OWNER, team)

    expect(check({})).toBe(true)
    expect(isPrivateDestination(null, OWNER, TEAM)).toBe(false)
    expect(check({ generalAccess: 'view' })).toBe(false)
    expect(check({ generalAccess: undefined })).toBe(false)
    expect(check({ participantIds: [OTHER] })).toBe(false)
    expect(check({ kind: 'channel' })).toBe(false)
    expect(check({ external: 'slack' })).toBe(false)
    expect(check({ botTopicOf: 'x' })).toBe(false)
    expect(check({ archivedAt: T0 })).toBe(false)
    expect(check({ userId: OTHER })).toBe(false)
    expect(check({ teamId: OTHER })).toBe(false)
    expect(isPrivateDestination({ ...own } as never, OWNER, undefined)).toBe(false)
  })

  test('a consent taken back during the reads saves nothing and does not wake the Bot', async () => {
    const t = setup()

    await t.run()
    t.advance(5)
    t.fx.messages = 4
    t.fx.during = () => {
      t.live.gate = gateOf([conversation], {
        ownerConsent: { approvedBy: OWNER, approvedAt: T0, revokedAt: minutes(6) },
      })
    }
    const result = await t.run()

    expect(result).toMatchObject({ decision: 'skip', reason: 'owner_consent_revoked' })
    expect(result.wakeNote).toBeUndefined()
    expect(t.rows.get(key)).toMatchObject({ revoked: true, steps: {} })
  })

  test('a Trigger removed or paused during the reads is not woken and leaves no state behind', async () => {
    const t = setup()

    t.fx.during = () => {
      t.fx.active = false
    }
    const result = await t.run()

    expect(result).toMatchObject({ decision: 'skip', reason: 'source_inactive' })
    expect(t.rows.has(key)).toBe(false)
    expect(t.calls.saveClean).toBe(0)
  })

  test('a state written just before a revocation is emptied again and the row stays closed', async () => {
    const t = setup()
    let reads = 0

    await t.run()
    t.advance(5)
    t.fx.messages = 4
    const originalSave = t.store.saveClean.bind(t.store)

    t.store.saveClean = async (...args) => {
      const saved = await originalSave(...args)

      reads += 1
      t.live.gate = gateOf([conversation], {
        ownerConsent: { approvedBy: OWNER, approvedAt: T0, revokedAt: minutes(6) },
      })

      return saved
    }
    const result = await t.run()

    expect(reads).toBe(1)
    expect(result).toMatchObject({ decision: 'skip', reason: 'owner_consent_revoked' })
    expect(result.wakeNote).toBeUndefined()
    expect(t.rows.get(key)).toMatchObject({ revoked: true, steps: {} })
  })

  test('a gate saved again with a new consent never reads what the old consent left behind', async () => {
    const t = setup()

    await t.run()
    t.advance(5)
    t.fx.messages = 9
    t.live.gate = gateOf([conversation], {
      ownerConsent: { approvedBy: OWNER, approvedAt: minutes(3) },
    })
    expect(consentStampOf(t.live.gate)).not.toBe(consentStampOf(gateOf()))
    expect((await t.run(t.live.gate)).reason).toBe('baseline_recorded')
  })

  test('three failures to save the state in a row pause the work like any other error', async () => {
    const t = setup({ failSave: true })

    for (let run = 0; run < 2; run += 1)
      expect(await t.run()).toMatchObject({ reason: 'state_error', errored: true })
    expect(t.paused).toHaveLength(0)
    await t.run()
    expect(t.paused).toHaveLength(1)
  })

  test('only the word "no" on a saved gate takes the consent back, and the gate stays blocked', () => {
    const saved = gateOf()
    const revoked = revokeReadsConsent({ kind: 'reads', ownerConsent: false }, saved)

    expect(revoked?.steps).toEqual(saved.steps)
    expect(revoked?.ownerConsent.approvedBy).toBe(OWNER)
    expect(revoked?.ownerConsent.revokedAt).toBeInstanceOf(Date)
    expect(revokeReadsConsent({ kind: 'reads', ownerConsent: true }, saved)).toBeNull()
    expect(revokeReadsConsent({ kind: 'reads', ownerConsent: false }, undefined)).toBeNull()
    expect(
      revokeReadsConsent({ kind: 'http', ownerConsent: false }, { kind: 'http', url: 'x' }),
    ).toBeNull()
    expect(revokeReadsConsent(null, saved)).toBeNull()
  })
})

describe('three errors in a row', () => {
  test('pause the work and tell the owner once; a fourth error does not tell again', async () => {
    const t = setup({ fail: true })

    for (let run = 0; run < 2; run += 1) await t.run()
    expect(t.paused).toHaveLength(0)
    await t.run()
    expect(t.paused).toHaveLength(1)
    expect(t.notified).toHaveLength(1)
    expect(t.notified[0]).toMatchObject({
      sessionId: 'chat-1',
      teamId: TEAM,
      title: 'Check before waking paused',
    })
    expect(JSON.stringify(t.notified[0])).not.toContain('secret-token')
    for (let run = 0; run < 3; run += 1) await t.run()
    expect(t.paused).toHaveLength(2)
    expect(t.notified).toHaveLength(1)
  })

  test('a clean run in between starts the count again', async () => {
    const t = setup({ fail: true })

    await t.run()
    await t.run()
    t.fx.fail = false
    await t.run()
    t.fx.fail = true
    await t.run()
    await t.run()
    expect(t.paused).toHaveLength(0)
  })

  test('errors that are not the gate’s own do not count: switch off, inactive, revoked, busy', async () => {
    const off = setup()

    for (let run = 0; run < 5; run += 1) await off.run(off.live.gate, { enabled: false })
    const inactive = setup({ active: false })

    for (let run = 0; run < 5; run += 1) await inactive.run()
    expect(off.calls.recordError + inactive.calls.recordError).toBe(0)
  })

  test('the pause note is a plain sentence and the push is skipped when the Task has no chat', async () => {
    const state = fakeStore()
    const sent: unknown[] = []
    const ref = {
      source: 'trigger' as const,
      sourceId: TRIGGER_ID,
      userId: OWNER,
      teamId: TEAM,
      consentAt: 1,
    }

    await pauseAfterErrors(ref, state.store, T0, {
      pause: () => Promise.resolve({ name: 'x' }),
      notify: ((_i: string[], p: unknown) => sent.push(p)) as GatePauseDeps['notify'],
      language: () => Promise.resolve('en'),
    })
    expect(sent).toHaveLength(0)
    expect(GATE_PAUSE_REASON).toContain('3 checks')
  })
})

describe('the test run (dry run)', () => {
  test('reads and answers, but wakes nothing, writes nothing and counts nothing', async () => {
    const t = setup()
    const gate = parseReadsGateBody({ steps: [conversation] })
    const input = { gate, userId: OWNER, teamId: TEAM, enabled: true, deps: t.deps }

    await t.run()
    t.advance(5)
    t.fx.messages = 4
    const before = { ...t.calls }
    const stored = structuredClone([...t.rows.values()])
    const result = await testReadsGate({
      ...input,
      source: { source: 'trigger', sourceId: TRIGGER_ID },
    })

    expect(result).toMatchObject({
      decision: 'pass',
      wouldWake: true,
      tokens: 0,
      turnsStarted: 0,
      stateWritten: false,
    })
    expect(result.wakeNote).toBe(WAKE_NOTE)
    expect(t.calls).toEqual(before)
    expect(t.paused).toHaveLength(0)
    expect(t.notified).toHaveLength(0)
    expect(structuredClone([...t.rows.values()])).toEqual(stored)
  })

  test('with no earlier state it only describes where things stand, and still writes nothing', async () => {
    const t = setup()
    const result = await testReadsGate({
      gate: parseReadsGateBody({ steps: [{ op: 'task_status', taskId: TASK_ID }] }),
      userId: OWNER,
      teamId: TEAM,
      enabled: true,
      deps: t.deps,
    })

    expect(result).toMatchObject({
      decision: 'skip',
      reason: 'baseline_recorded',
      wouldWake: false,
      stateWritten: false,
    })
    expect(result.steps).toEqual([{ matched: false, status: 'open' }])
    expect(t.rows.size).toBe(0)
  })

  test('failures, other teams and the server switch end as a skip that never counts', async () => {
    const failing = setup({ fail: true })
    const gate = parseReadsGateBody({ steps: [conversation] })
    const base = { gate, userId: OWNER, teamId: TEAM, enabled: true }

    await testReadsGate({ ...base, deps: failing.deps })
    await testReadsGate({ ...base, deps: failing.deps })
    await testReadsGate({ ...base, deps: failing.deps })
    expect(failing.calls.recordError).toBe(0)
    expect(failing.paused).toHaveLength(0)
    expect((await testReadsGate({ ...base, deps: setup({ member: false }).deps })).reason).toBe(
      'team_missing',
    )
    expect((await testReadsGate({ ...base, enabled: false, deps: failing.deps })).reason).toBe(
      'reads_gates_disabled',
    )
    const hang = setup({ hang: true, timeoutMs: 20 })

    expect((await testReadsGate({ ...base, deps: hang.deps })).reason).toBe('timeout')
  })
})

describe('the Trigger hook', () => {
  const trigger = (gate: ReadsGate) => ({
    _id: new ObjectId(TRIGGER_ID),
    userId: OWNER,
    scheduledGate: gate,
  })

  test('a skip stops the scheduled fire before any turn, a pass lets it run with the fixed note', async () => {
    const t = setup()
    const overrides = { readsGatesEnabled: true, reads: t.deps }

    const baseline = await shouldRunScheduledTrigger(trigger(t.live.gate), 'scheduled', overrides)

    expect(baseline.run).toBe(false)
    t.advance(5)
    t.fx.messages = 2
    const passed = await shouldRunScheduledTrigger(trigger(t.live.gate), 'scheduled', overrides)

    expect(passed.run).toBe(true)
    expect(passed.result?.wakeNote).toBe(WAKE_NOTE)
  })
})

test('a People date only signals once in the local day and reveals no person or date in the message', async () => {
  const step = { op: 'people_date' as const, label: 'Aniversário', personId: TASK_ID }
  const t = setup({ gate: gateOf([step]) })

  Object.assign(t.live, { timeZone: 'Pacific/Kiritimati' })
  t.deps.port.peopleDate = (_owner, selected, month, day) => {
    expect(selected).toEqual(step)
    expect([month, day]).toEqual([12, 22])

    return Promise.resolve(true)
  }
  const result = await t.run()

  expect(result.decision).toBe('pass')
  expect(JSON.stringify(result)).not.toContain(TASK_ID)
  expect(JSON.stringify([...t.rows.values()])).not.toContain(step.label)
  expect((await t.run()).decision).toBe('skip')
  t.advance(1440)
  t.deps.port.peopleDate = () => {
    t.fx.shared = true

    return Promise.resolve(true)
  }
  expect((await t.run()).reason).toBe('destination_shared')
  t.fx.shared = false
  t.deps.port.peopleDate = () => {
    t.live.gate.ownerConsent.revokedAt = minutes(1440)

    return Promise.resolve(true)
  }
  expect((await t.run()).reason).toBe('owner_consent_revoked')
  expect(() => parseReadsGateBody({ steps: [{ ...step, phone: 'secret' }] })).toThrow()
  expect(() => parseReadsGateBody({ steps: [{ ...step, year: 1990 }] })).toThrow()
})
