// Mexerica (MEP-902): unit tests for atomic handoff adoption lease acquisition, confirmation, and cleanup.
import { beforeEach, describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'

import {
  HANDOFF_ADOPTION_LEASE_MS,
  acquireConversationHandoffAdoption,
  clearConversationHandedOffTurn,
  confirmConversationHandoffAdoption,
  confirmHandoffBeforeLoad,
  releaseConversationHandoffAdoption,
  releasePublishedHandoffAdoptions,
} from './handoff-turn-fence'

import type { AgentConversation, ConversationPreviewContext } from '@/lib/agent/db/shared'
import type { RuntimeHandoff } from '@/lib/claude-code-preview/runtime-handoff-store'

type Doc = {
  sessionId: string
  teamId: string
  userId: string
  claudeCodePreviewContext?: ConversationPreviewContext
}

let doc: Doc | null = null

function readPath(obj: Record<string, unknown>, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (acc, key) =>
        acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[key] : undefined,
      obj,
    )
}

function setPath(obj: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split('.')
  let cur = obj

  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i]!

    if (!cur[key] || typeof cur[key] !== 'object') cur[key] = {}
    cur = cur[key] as Record<string, unknown>
  }
  cur[parts.at(-1)!] = value
}

function unsetPath(obj: Record<string, unknown>, path: string): void {
  const parts = path.split('.')
  let cur: unknown = obj

  for (let i = 0; i < parts.length - 1; i++) {
    if (!cur || typeof cur !== 'object') return
    cur = (cur as Record<string, unknown>)[parts[i]!]
  }
  if (cur && typeof cur === 'object') Reflect.deleteProperty(cur, parts.at(-1)!)
}

function matchesCondition(actual: unknown, cond: unknown): boolean {
  if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
    const op = cond as Record<string, unknown>

    if ('$exists' in op) return op.$exists ? actual !== undefined : actual === undefined
    if ('$lte' in op) return actual instanceof Date && actual <= (op.$lte as Date)
    if ('$gt' in op) return actual instanceof Date && actual > (op.$gt as Date)
  }

  return actual === cond
}

function matchesFilter(target: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  for (const [key, value] of Object.entries(filter)) {
    if (key === '$or') {
      const branches = value as Record<string, unknown>[]

      if (!branches.some((branch) => matchesFilter(target, branch))) return false
      continue
    }
    if (!matchesCondition(readPath(target, key), value)) return false
  }

  return true
}

useDb({
  db: () => ({
    collection: () => ({
      updateOne: (
        filter: Record<string, unknown>,
        update: { $set?: Record<string, unknown>; $unset?: Record<string, unknown> },
      ) => {
        const target = doc as Record<string, unknown> | null

        if (!target || !matchesFilter(target, filter)) {
          return Promise.resolve({ matchedCount: 0, modifiedCount: 0 })
        }
        for (const [k, v] of Object.entries(update.$set ?? {})) setPath(target, k, v)
        for (const k of Object.keys(update.$unset ?? {})) unsetPath(target, k)

        return Promise.resolve({ matchedCount: 1, modifiedCount: 1 })
      },
    }),
  }),
})

const baseInput = {
  sessionId: 'conv-1',
  teamId: 'team-1',
  ownerUserId: 'owner-1',
  mode: 'handedOff' as const,
  turnKey: 'turn-1',
  turnOrigin: 'user' as const,
}

beforeEach(() => {
  doc = {
    sessionId: 'conv-1',
    teamId: 'team-1',
    userId: 'owner-1',
    claudeCodePreviewContext: { handedOffTurnKey: 'turn-1' },
  }
})

describe('handoff-turn-fence atomic lease lifecycle', () => {
  test('acquire refuses to overwrite an active unexpired adoption, then allows takeover after expiry', async () => {
    const t0 = new Date('2026-01-01T00:00:00.000Z')
    const tWithin = new Date(t0.getTime() + 60_000)
    const tExpired = new Date(t0.getTime() + HANDOFF_ADOPTION_LEASE_MS)

    expect(
      await acquireConversationHandoffAdoption({ ...baseInput, adoptionId: 'adopt-1', now: t0 }),
    ).toBe(true)
    expect(doc?.claudeCodePreviewContext?.handoffAdoptionId).toBe('adopt-1')

    // Duplicate/concurrent adoption while lease is active MUST fail without overwriting adopt-1.
    expect(
      await acquireConversationHandoffAdoption({
        ...baseInput,
        adoptionId: 'adopt-2',
        now: tWithin,
      }),
    ).toBe(false)
    expect(doc?.claudeCodePreviewContext?.handoffAdoptionId).toBe('adopt-1')

    // Once the lease expires, a new adopter can cleanly take over.
    expect(
      await acquireConversationHandoffAdoption({
        ...baseInput,
        adoptionId: 'adopt-2',
        now: tExpired,
      }),
    ).toBe(true)
    expect(doc?.claudeCodePreviewContext?.handoffAdoptionId).toBe('adopt-2')
  })

  test('confirm strictly requires the owning adoptionId and unexpired lease, never overwriting ownership', async () => {
    const t0 = new Date('2026-01-01T00:00:00.000Z')
    const tValid = new Date(t0.getTime() + 10_000)
    const tExpired = new Date(t0.getTime() + HANDOFF_ADOPTION_LEASE_MS + 1)

    // Confirm fails before acquisition (never mints ownership).
    expect(
      await confirmConversationHandoffAdoption({ ...baseInput, adoptionId: 'adopt-1', now: t0 }),
    ).toBe(false)
    expect(doc?.claudeCodePreviewContext?.handoffAdoptionId).toBeUndefined()

    expect(
      await acquireConversationHandoffAdoption({ ...baseInput, adoptionId: 'adopt-1', now: t0 }),
    ).toBe(true)

    // Wrong adoptionId is refused and does not mutate ownership.
    expect(
      await confirmConversationHandoffAdoption({
        ...baseInput,
        adoptionId: 'adopt-other',
        now: tValid,
      }),
    ).toBe(false)
    expect(doc?.claudeCodePreviewContext?.handoffAdoptionId).toBe('adopt-1')

    // Owning adoptionId confirms and refreshes expiry.
    expect(
      await confirmConversationHandoffAdoption({
        ...baseInput,
        adoptionId: 'adopt-1',
        now: tValid,
      }),
    ).toBe(true)

    // Expired lease fails confirmation.
    expect(
      await confirmConversationHandoffAdoption({
        ...baseInput,
        adoptionId: 'adopt-1',
        now: new Date(tExpired.getTime() + 10_000),
      }),
    ).toBe(false)
  })

  test('release and terminal clear are scoped strictly to the owning adoptionId', async () => {
    const t0 = new Date('2026-01-01T00:00:00.000Z')

    expect(
      await acquireConversationHandoffAdoption({ ...baseInput, adoptionId: 'adopt-1', now: t0 }),
    ).toBe(true)

    // Wrong adoptionId cannot release or clear.
    await releaseConversationHandoffAdoption('conv-1', 'team-1', 'adopt-other')
    expect(doc?.claudeCodePreviewContext?.handoffAdoptionId).toBe('adopt-1')
    await clearConversationHandedOffTurn('conv-1', 'team-1', 'turn-1', 'adopt-other')
    expect(doc?.claudeCodePreviewContext?.handedOffTurnKey).toBe('turn-1')

    // Release clears lease only, preserving handedOffTurnKey for retry or graceful re-handoff.
    await releaseConversationHandoffAdoption('conv-1', 'team-1', 'adopt-1')
    expect(doc?.claudeCodePreviewContext?.handoffAdoptionId).toBeUndefined()
    expect(doc?.claudeCodePreviewContext?.handoffAdoptionExpiresAt).toBeUndefined()
    expect(doc?.claudeCodePreviewContext?.handedOffTurnKey).toBe('turn-1')

    // Re-acquire after explicit release succeeds, then terminal clear removes everything.
    expect(
      await acquireConversationHandoffAdoption({ ...baseInput, adoptionId: 'adopt-2', now: t0 }),
    ).toBe(true)
    await clearConversationHandedOffTurn('conv-1', 'team-1', 'turn-1', 'adopt-2')
    expect(doc?.claudeCodePreviewContext).toEqual({})
  })

  test('confirmHandoffBeforeLoad releases the session claim whenever confirmation fails or throws', async () => {
    const handoff: RuntimeHandoff = {
      teamId: 'team-1',
      conversationId: 'conv-1',
      ownerUserId: 'owner-1',
      actorUserId: 'actor-1',
      locale: 'en-US',
      turnKey: 'turn-1',
      turnOrigin: 'user',
      at: Date.now(),
    }
    let released = 0
    const releaseClaim = () => {
      released++
    }

    // Without prior acquisition, confirmation fails and releases the run claim.
    const res = await confirmHandoffBeforeLoad({
      handoff,
      expectedMode: 'handedOff',
      adoptionId: 'adopt-missing',
      store: {
        getConversationBySessionId: () => Promise.resolve(doc as unknown as AgentConversation),
      },
      hasActiveRun: () => Promise.resolve(null),
      claimSessionRun: () => Promise.resolve(releaseClaim),
    })

    expect(res).toBeNull()
    expect(released).toBe(1)

    // Graceful re-handoff releases active adoption leases on published sessions.
    await acquireConversationHandoffAdoption({ ...baseInput, adoptionId: 'adopt-pub' })
    const sessions: { conversationId: string; teamId: string; handoffAdoptionId?: string }[] = [
      { conversationId: 'conv-1', teamId: 'team-1', handoffAdoptionId: 'adopt-pub' },
    ]

    await releasePublishedHandoffAdoptions(sessions, releaseConversationHandoffAdoption)
    expect(sessions[0]!.handoffAdoptionId).toBeUndefined()
    expect(doc?.claudeCodePreviewContext?.handoffAdoptionId).toBeUndefined()
    expect(doc?.claudeCodePreviewContext?.handedOffTurnKey).toBe('turn-1')
  })
})
