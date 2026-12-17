import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import {
  closeWriteStep,
  discardUnstartedStep,
  findMatchingDoubt,
  hasBlockingWriteDoubts,
  listOpenDoubts,
  markReadCheckObserved,
  markToolInFlight,
  markWaitingApproval,
  promoteSessionOpenStepsToDoubt,
  promoteTurnOpenStepsToDoubt,
  reconcileOrphanedOpenSteps,
  recordOpenWriteStep,
  registerActiveTurn,
  settleDoubt,
  settleVerifiedDoubtsOnCleanFinish,
  unmarkToolInFlight,
  unregisterActiveTurn,
} from './write-doubt-store'
import { MAX_DOUBTS_PER_SESSION, MAX_OPEN_STEPS_PER_SESSION } from './write-doubt-types'

import type { WriteStepGuardCollection } from './write-doubt-store'
import type { WriteStepGuardDoc } from './write-doubt-types'

function matches(doc: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  return Object.entries(filter).every(([key, expected]) => {
    if (key === '$or' && Array.isArray(expected))
      return expected.some((sub) => matches(doc, sub as Record<string, unknown>))
    const actual = doc[key]

    if (
      expected &&
      typeof expected === 'object' &&
      !(expected instanceof ObjectId) &&
      !(expected instanceof Date)
    ) {
      const op = expected as Record<string, unknown>

      if ('$in' in op && Array.isArray(op.$in))
        return op.$in.some((item) => String(item) === String(actual))
      if ('$ne' in op) return String(actual) !== String(op.$ne)
      if ('$nin' in op && Array.isArray(op.$nin))
        return !op.$nin.some((item) => String(item) === String(actual))
    }

    return String(actual) === String(expected)
  })
}

function applyUpdate(doc: Record<string, unknown>, update: Record<string, unknown>): void {
  const set = update.$set as Record<string, unknown> | undefined
  const unset = update.$unset as Record<string, unknown> | undefined

  if (set) Object.assign(doc, set)
  if (unset) for (const key of Object.keys(unset)) delete doc[key]
}

export function createInMemoryGuardCollection(): WriteStepGuardCollection {
  const docs: WriteStepGuardDoc[] = []

  return {
    createIndex: async () => 'idx',
    findOne: (async (
      filter: Record<string, unknown>,
      options?: { sort?: Record<string, 1 | -1> },
    ) => {
      let list = docs.filter((d) => matches(d as unknown as Record<string, unknown>, filter))
      const sort = options?.sort

      if (sort) {
        list = [...list].sort((a, b) => {
          for (const [k, dir] of Object.entries(sort)) {
            const av =
              ((a as unknown as Record<string, unknown>)[k] as Date | undefined)?.getTime() ?? 0
            const bv =
              ((b as unknown as Record<string, unknown>)[k] as Date | undefined)?.getTime() ?? 0

            if (av !== bv) return dir * (av - bv)
          }

          return 0
        })
      }

      return list[0] ?? null
    }) as unknown as WriteStepGuardCollection['findOne'],
    countDocuments: async (filter) =>
      docs.filter((d) =>
        matches(d as unknown as Record<string, unknown>, filter as Record<string, unknown>),
      ).length,
    updateOne: async (filter, update, options) => {
      const idx = docs.findIndex((d) =>
        matches(d as unknown as Record<string, unknown>, filter as Record<string, unknown>),
      )

      if (idx >= 0) {
        applyUpdate(
          docs[idx] as unknown as Record<string, unknown>,
          update as Record<string, unknown>,
        )

        return {
          matchedCount: 1,
          modifiedCount: 1,
          upsertedCount: 0,
          upsertedId: null,
          acknowledged: true,
        }
      }
      if ((options as { upsert?: boolean } | undefined)?.upsert) {
        const onInsert = (update as { $setOnInsert?: Record<string, unknown> }).$setOnInsert ?? {}
        const created = { _id: new ObjectId(), ...onInsert } as WriteStepGuardDoc

        applyUpdate(
          created as unknown as Record<string, unknown>,
          update as Record<string, unknown>,
        )
        docs.push(created)

        return {
          matchedCount: 0,
          modifiedCount: 0,
          upsertedCount: 1,
          upsertedId: created._id!,
          acknowledged: true,
        }
      }

      return {
        matchedCount: 0,
        modifiedCount: 0,
        upsertedCount: 0,
        upsertedId: null,
        acknowledged: true,
      }
    },
    updateMany: async (filter, update) => {
      let modifiedCount = 0

      for (const doc of docs) {
        if (matches(doc as unknown as Record<string, unknown>, filter as Record<string, unknown>)) {
          applyUpdate(doc as unknown as Record<string, unknown>, update as Record<string, unknown>)
          modifiedCount++
        }
      }

      return {
        matchedCount: modifiedCount,
        modifiedCount,
        upsertedCount: 0,
        upsertedId: null,
        acknowledged: true,
      }
    },
    find: ((filter: Record<string, unknown>) => {
      let result = docs.filter((d) => matches(d as unknown as Record<string, unknown>, filter))
      const cursor = {
        sort(spec: Record<string, 1 | -1>) {
          result = [...result].sort((a, b) => {
            for (const [k, dir] of Object.entries(spec)) {
              const av =
                ((a as unknown as Record<string, unknown>)[k] as Date | undefined)?.getTime() ?? 0
              const bv =
                ((b as unknown as Record<string, unknown>)[k] as Date | undefined)?.getTime() ?? 0

              if (av !== bv) return dir * (av - bv)
            }

            return 0
          })

          return cursor
        },
        limit(n: number) {
          result = result.slice(0, n)

          return cursor
        },
        toArray: async () => result,
      }

      return cursor
    }) as unknown as WriteStepGuardCollection['find'],
  }
}

const baseStep = (
  toolCallId: string,
  overrides: Partial<Parameters<typeof recordOpenWriteStep>[0]> = {},
) => ({
  teamId: 't1',
  sessionId: 's1',
  toolCallId,
  turnKey: 'turn-1',
  canonicalTool: 'Bash',
  displayName: 'Bash',
  inputHash: 'abcd1234',
  argSummary: '{"command":"ls"}',
  ...overrides,
})

describe('write-doubt store atomic state transitions', () => {
  test('waiting_approval never becomes doubt and transitions cleanly on discard or approval', async () => {
    const col = createInMemoryGuardCollection()

    await markWaitingApproval(baseStep('c1'), col)
    expect(await promoteTurnOpenStepsToDoubt('t1', 's1', 'turn-1', 'timeout', col)).toBe(0)
    expect(await listOpenDoubts('t1', 's1', 10, col)).toEqual([])

    await markWaitingApproval(baseStep('c2'), col)
    await discardUnstartedStep('t1', 's1', 'c2', col)
    await recordOpenWriteStep(baseStep('c3'), {}, col)
    expect(await promoteTurnOpenStepsToDoubt('t1', 's1', 'turn-1', 'timeout', col)).toBe(1)
    expect((await listOpenDoubts('t1', 's1', 10, col)).map((d) => d.doubtReason)).toEqual([
      'timeout',
    ])
  })

  test('reconciles orphaned open steps across turns and enforces tenant isolation', async () => {
    const col = createInMemoryGuardCollection()

    await recordOpenWriteStep(baseStep('c1', { turnKey: 'turn-dead' }), {}, col)
    await recordOpenWriteStep(baseStep('c2', { turnKey: 'turn-live' }), {}, col)
    await recordOpenWriteStep(baseStep('c3', { teamId: 't2', turnKey: 'turn-dead' }), {}, col)

    expect(await reconcileOrphanedOpenSteps('t1', 's1', 'turn-live', col)).toBe(1)
    const t1Doubts = await listOpenDoubts('t1', 's1', 10, col)

    expect(t1Doubts).toHaveLength(1)
    expect(t1Doubts[0]?.doubtReason).toBe('crash_or_restart')
    expect(await listOpenDoubts('t2', 's1', 10, col)).toEqual([])
  })

  test('settles only on explicit decision or verified clean finish and enforces caps', async () => {
    const col = createInMemoryGuardCollection()

    await recordOpenWriteStep(baseStep('c1'), {}, col)
    await closeWriteStep('t1', 's1', 'c1', { outcomeUnknown: true }, col)
    const doubt = await findMatchingDoubt('t1', 's1', 'Bash', col)

    expect(doubt?.doubtReason).toBe('connector_outcome_unknown')
    await markReadCheckObserved('t1', 's1', 'turn-2', 'Read', col)
    expect(await settleVerifiedDoubtsOnCleanFinish('t1', 's1', 'turn-2', new Set(), col)).toBe(1)
    expect(await hasBlockingWriteDoubts('t1', 's1', col)).toBe(false)

    for (let i = 0; i < MAX_DOUBTS_PER_SESSION + 4; i++) {
      await recordOpenWriteStep(baseStep(`cap-${i}`, { now: new Date(1000 + i) }), {}, col)
    }
    await promoteSessionOpenStepsToDoubt('t1', 's1', 'disconnect', col)
    expect(await listOpenDoubts('t1', 's1', 50, col)).toHaveLength(MAX_DOUBTS_PER_SESSION)

    const colOpen = createInMemoryGuardCollection()
    let accepted = 0

    for (let i = 0; i < MAX_OPEN_STEPS_PER_SESSION + 5; i++) {
      if (await recordOpenWriteStep(baseStep(`open-${i}`), {}, colOpen)) accepted++
    }
    expect(accepted).toBe(MAX_OPEN_STEPS_PER_SESSION)

    const [first] = await listOpenDoubts('t1', 's1', 1, col)

    expect(await settleDoubt('t1', 's1', first!.id, 'rejected_by_user', 'u1', col)).toBe(true)
  })

  test('sets expiresAt on open/waiting_approval, scopes read checks, and protects active in-flight steps', async () => {
    const col = createInMemoryGuardCollection()
    const now = new Date('2026-12-17T00:00:00.000Z')

    await markWaitingApproval(baseStep('w1', { now }), col)
    expect((await col.findOne({ toolCallId: 'w1' }))?.expiresAt).toBeInstanceOf(Date)

    await recordOpenWriteStep(baseStep('o1', { canonicalTool: 'Edit', now }), {}, col)
    expect((await col.findOne({ toolCallId: 'o1' }))?.expiresAt).toBeInstanceOf(Date)
    expect((await col.findOne({ toolCallId: 'o1' }))?.argSummary).toBe('{"command":"ls"}')
    // Follow-up tool_call_update without rawInput must not blank existing argSummary/inputHash.
    await recordOpenWriteStep(
      baseStep('o1', { canonicalTool: 'Edit', inputHash: 'empty', argSummary: '', now }),
      { inProgress: true },
      col,
    )
    expect((await col.findOne({ toolCallId: 'o1' }))?.argSummary).toBe('{"command":"ls"}')
    expect((await col.findOne({ toolCallId: 'o1' }))?.inputHash).toBe('abcd1234')

    await recordOpenWriteStep(baseStep('c1', { canonicalTool: 'channel_post', now }), {}, col)
    await promoteSessionOpenStepsToDoubt('t1', 's1', 'timeout', col, now)

    await markReadCheckObserved('t1', 's1', 'turn-2', 'ask_user', col)
    expect(
      (await findMatchingDoubt('t1', 's1', 'Edit', col))?.readVerifiedInTurnKey,
    ).toBeUndefined()

    await markReadCheckObserved('t1', 's1', 'turn-2', 'Read', col)
    expect((await findMatchingDoubt('t1', 's1', 'Edit', col))?.readVerifiedInTurnKey).toBe('turn-2')
    expect(
      (await findMatchingDoubt('t1', 's1', 'channel_post', col))?.readVerifiedInTurnKey,
    ).toBeUndefined()

    const colLive = createInMemoryGuardCollection()

    await recordOpenWriteStep(baseStep('in-flight', { turnKey: 'turn-other' }), {}, colLive)
    await recordOpenWriteStep(baseStep('active-turn-step', { turnKey: 'turn-active' }), {}, colLive)
    await recordOpenWriteStep(baseStep('dead-step', { turnKey: 'turn-crashed' }), {}, colLive)

    markToolInFlight('s1', 'in-flight')
    registerActiveTurn('s1', 'turn-active')
    try {
      expect(await reconcileOrphanedOpenSteps('t1', 's1', 'turn-current', colLive)).toBe(1)
      expect((await colLive.findOne({ toolCallId: 'in-flight' }))?.state).toBe('open')
      expect((await colLive.findOne({ toolCallId: 'active-turn-step' }))?.state).toBe('open')
      expect((await colLive.findOne({ toolCallId: 'dead-step' }))?.state).toBe('doubt')
    } finally {
      unmarkToolInFlight('s1', 'in-flight')
      unregisterActiveTurn('s1', 'turn-active')
    }

    // Late clean completion after reconcileOrphanedOpenSteps settles crash_or_restart doubt to closed.
    const colLate = createInMemoryGuardCollection()

    await recordOpenWriteStep(
      baseStep('late-call-1', { canonicalTool: 'Bash', turnKey: 'turn-1' }),
      { inProgress: true },
      colLate,
    )
    expect(await reconcileOrphanedOpenSteps('t1', 's1', 'turn-2', colLate)).toBe(1)
    expect(await listOpenDoubts('t1', 's1', 10, colLate)).toHaveLength(1)

    await closeWriteStep('t1', 's1', 'late-call-1', { outcomeUnknown: false }, colLate)
    expect(await listOpenDoubts('t1', 's1', 10, colLate)).toEqual([])
    expect((await colLate.findOne({ toolCallId: 'late-call-1' }))?.state).toBe('closed')

    // Late closeWriteStep must NOT close timeout or cancelled doubts.
    await recordOpenWriteStep(baseStep('timeout-call', { canonicalTool: 'Bash' }), {}, colLate)
    await promoteSessionOpenStepsToDoubt('t1', 's1', 'timeout', colLate)
    await recordOpenWriteStep(baseStep('cancel-call', { canonicalTool: 'Edit' }), {}, colLate)
    await promoteSessionOpenStepsToDoubt('t1', 's1', 'cancelled', colLate)
    await closeWriteStep('t1', 's1', 'timeout-call', { outcomeUnknown: false }, colLate)
    await closeWriteStep('t1', 's1', 'cancel-call', { outcomeUnknown: false }, colLate)
    expect(await listOpenDoubts('t1', 's1', 10, colLate)).toHaveLength(2)
    expect((await colLate.findOne({ toolCallId: 'timeout-call' }))?.state).toBe('doubt')
    expect((await colLate.findOne({ toolCallId: 'cancel-call' }))?.state).toBe('doubt')
  })
})
