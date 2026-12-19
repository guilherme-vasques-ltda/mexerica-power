import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'

import type { Proposal } from './proposal-store'
import type { Loop } from '@/mexerica/loops/store'

const proposalRows = new Map<string, Proposal>()
const loopRows = new Map<string, Loop>()
let mutateBeforeLoopUpdate: (() => void) | null = null

function matches(row: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  for (const [key, expected] of Object.entries(filter)) {
    if (key === '$or' && Array.isArray(expected)) {
      if (!expected.some((branch) => matches(row, branch as Record<string, unknown>))) return false
      continue
    }
    const actual = row[key]

    if (
      expected &&
      typeof expected === 'object' &&
      !(expected instanceof ObjectId) &&
      !(expected instanceof Date)
    ) {
      const ops = expected as Record<string, unknown>

      if ('$exists' in ops && (actual !== undefined) !== ops.$exists) return false
      if ('$gt' in ops && !(actual instanceof Date && actual > (ops.$gt as Date))) return false
      if ('$lt' in ops && !(actual instanceof Date && actual < (ops.$lt as Date))) return false
      if ('$in' in ops && Array.isArray(ops.$in) && !ops.$in.includes(actual)) return false
      continue
    }
    if (actual instanceof ObjectId && expected instanceof ObjectId) {
      if (!actual.equals(expected)) return false
    } else if (actual instanceof Date && expected instanceof Date) {
      if (actual.getTime() !== expected.getTime()) return false
    } else if (actual !== expected) {
      return false
    }
  }

  return true
}

useDb({
  db: () => ({
    collection: (name: string) => {
      if (name === 'mexerica_berga_proposals') {
        return {
          findOne: (filter: Record<string, unknown>) =>
            Promise.resolve(
              [...proposalRows.values()].find((r) => matches(r as never, filter)) ?? null,
            ),
          findOneAndUpdate: (
            filter: Record<string, unknown>,
            update: { $setOnInsert?: Proposal; $set?: Partial<Proposal> },
            options?: { upsert?: boolean },
          ) => {
            const id = filter._id as string
            const existing = proposalRows.get(id)

            if (options?.upsert) {
              if (!existing && update.$setOnInsert) {
                const inserted = { ...update.$setOnInsert, _id: id }

                proposalRows.set(id, inserted)

                return Promise.resolve(inserted)
              }

              return Promise.resolve(existing ?? null)
            }
            if (!existing || !matches(existing as never, filter)) return Promise.resolve(null)
            const next = { ...existing, ...(update.$set ?? {}) }

            proposalRows.set(id, next)

            return Promise.resolve(next)
          },
          updateOne: (
            filter: Record<string, unknown>,
            update: { $set?: Partial<Proposal>; $unset?: Record<string, string> },
          ) => {
            const row = proposalRows.get(filter._id as string)

            if (!row || !matches(row as never, filter)) return Promise.resolve({ matchedCount: 0 })
            let next: Proposal = { ...row, ...(update.$set ?? {}) }

            if (update.$unset) {
              next = Object.fromEntries(
                Object.entries(next).filter(([key]) => !(key in update.$unset!)),
              ) as Proposal
            }
            proposalRows.set(row._id, next)

            return Promise.resolve({ matchedCount: 1 })
          },
        }
      }
      if (name === 'mexerica_loops') {
        return {
          findOne: (filter: Record<string, unknown>) =>
            Promise.resolve(
              [...loopRows.values()].find((r) => matches(r as never, filter)) ?? null,
            ),
          findOneAndUpdate: (
            filter: Record<string, unknown>,
            update: { $set?: Partial<Loop>; $unset?: Record<string, string> },
          ) => {
            if (mutateBeforeLoopUpdate) {
              const hook = mutateBeforeLoopUpdate

              mutateBeforeLoopUpdate = null
              hook()
            }
            const found = [...loopRows.values()].find((r) => matches(r as never, filter))

            if (!found) return Promise.resolve(null)
            let next: Loop = { ...found, ...(update.$set ?? {}) }

            if (update.$unset) {
              next = Object.fromEntries(
                Object.entries(next).filter(([key]) => !(key in update.$unset!)),
              ) as Loop
            }
            loopRows.set(found._id.toHexString(), next)

            return Promise.resolve(next)
          },
          updateOne: (
            filter: Record<string, unknown>,
            update: { $set?: Partial<Loop>; $unset?: Record<string, string> },
          ) => {
            const found = [...loopRows.values()].find((r) => matches(r as never, filter))

            if (!found) return Promise.resolve({ matchedCount: 0, modifiedCount: 0 })
            let next: Loop = { ...found, ...(update.$set ?? {}) }

            if (update.$unset) {
              next = Object.fromEntries(
                Object.entries(next).filter(([key]) => !(key in update.$unset!)),
              ) as Loop
            }
            loopRows.set(found._id.toHexString(), next)

            return Promise.resolve({ matchedCount: 1, modifiedCount: 1 })
          },
        }
      }
      throw new Error(`unexpected collection ${name}`)
    },
  }),
})

const { answerBergaProposal, listTowerProposals, proposeBergaLoopControl } =
  await import('./proposals')

const actor = {
  teamId: 'team-1',
  userId: 'user-1',
  sessionId: 'berga-1',
  locale: 'pt-BR',
}

function makeLoop(over: Partial<Loop> = {}): Loop {
  const _id = new ObjectId()
  const now = new Date('2026-12-19T12:00:00Z')

  return {
    _id,
    userId: actor.userId,
    teamId: actor.teamId,
    sessionId: 'bot-1',
    requestedBy: actor.userId,
    reason: 'Resumo semanal',
    check: 'Verificar pendências',
    status: 'active',
    maxChecks: 8,
    checks: 1,
    deadlineAt: new Date('2026-12-26T12:00:00Z'),
    nextCheckAt: new Date('2026-12-19T13:00:00Z'),
    wakes: [],
    tokens: 0,
    createdAt: now,
    updatedAt: now,
    ...over,
  }
}

beforeEach(() => {
  proposalRows.clear()
  loopRows.clear()
  mutateBeforeLoopUpdate = null
})

describe('loop_control proposals', () => {
  test('pauses an unchanged loop after explicit confirmation', async () => {
    const loop = makeLoop()

    loopRows.set(loop._id.toHexString(), loop)
    const proposed = await proposeBergaLoopControl(actor, 'turn-1', {
      loopId: loop._id.toHexString(),
      operation: 'pause',
    })

    expect(proposed.kind).toBe('loop_control')
    expect(proposed.decision).toBe('pending')

    await answerBergaProposal({ teamId: actor.teamId, userId: actor.userId }, proposed.id, true)
    expect(loopRows.get(loop._id.toHexString())?.status).toBe('paused')
  })

  test('blocks confirmation when the loop changed after the proposal was created', async () => {
    const loop = makeLoop()

    loopRows.set(loop._id.toHexString(), loop)
    const proposed = await proposeBergaLoopControl(actor, 'turn-2', {
      loopId: loop._id.toHexString(),
      operation: 'pause',
    })

    // Simulate another edit or check advancing before the user confirms.
    loopRows.set(loop._id.toHexString(), {
      ...loop,
      checks: 2,
      updatedAt: new Date('2026-12-19T12:05:00Z'),
    })

    await expect(
      answerBergaProposal({ teamId: actor.teamId, userId: actor.userId }, proposed.id, true),
    ).rejects.toMatchObject({ code: 'berga_target_changed' })
    expect(loopRows.get(loop._id.toHexString())?.status).toBe('active')
    // Refused stale proposal is closed as declined so it stops showing as pending.
    expect(proposalRows.get(proposed.id)?.decision).toBe('decline')
    expect(proposalRows.get(proposed.id)?.result).toEqual({})
  })

  test('fails with berga_target_changed if the loop changes between digest check and pause CAS', async () => {
    const loop = makeLoop()

    loopRows.set(loop._id.toHexString(), loop)
    const proposed = await proposeBergaLoopControl(actor, 'turn-race', {
      loopId: loop._id.toHexString(),
      operation: 'pause',
    })

    mutateBeforeLoopUpdate = () => {
      loopRows.set(loop._id.toHexString(), {
        ...loop,
        checks: 2,
        updatedAt: new Date('2026-12-19T12:09:00Z'),
      })
    }

    await expect(
      answerBergaProposal({ teamId: actor.teamId, userId: actor.userId }, proposed.id, true),
    ).rejects.toMatchObject({ code: 'berga_target_changed' })
    expect(loopRows.get(loop._id.toHexString())?.status).toBe('active')
    expect(proposalRows.get(proposed.id)?.decision).toBe('decline')
  })

  test('keeps loop_control out of legacy proposals list for mobile and older clients', async () => {
    const loop = makeLoop()

    loopRows.set(loop._id.toHexString(), loop)
    proposalRows.set('bot-p', {
      _id: 'bot-p',
      teamId: actor.teamId,
      userId: actor.userId,
      locale: 'pt-BR',
      originSessionId: actor.sessionId,
      action: { kind: 'bot', name: 'Ajuda', role: 'Apoio' },
      name: 'Ajuda',
      newBotId: 'new-bot-1',
      createdAt: new Date('2026-12-19T12:00:00Z'),
      expiresAt: new Date('2026-12-26T12:00:00Z'),
    })
    const { partitionTowerProposals } = await import('./proposal-loop-control')
    const split = partitionTowerProposals([
      { id: 'bot-p', kind: 'bot' },
      { id: 'loop-p', kind: 'loop_control' },
    ])

    expect(split.proposals).toEqual([{ id: 'bot-p', kind: 'bot' }])
    expect(split.loopProposals).toEqual([{ id: 'loop-p', kind: 'loop_control' }])
    expect(typeof listTowerProposals).toBe('function')
  })

  test('refuses proposals targeting protected system loops', async () => {
    const loop = makeLoop({ sessionId: 'system:maintenance' })

    loopRows.set(loop._id.toHexString(), loop)
    await expect(
      proposeBergaLoopControl(actor, 'turn-3', {
        loopId: loop._id.toHexString(),
        operation: 'cancel',
      }),
    ).rejects.toMatchObject({ code: 'berga_loop_protected' })
  })
})
