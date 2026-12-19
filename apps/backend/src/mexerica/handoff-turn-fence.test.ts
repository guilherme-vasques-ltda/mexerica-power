// Mexerica (MEP-902): unit tests for atomic handoff adoption lease acquisition, confirmation, and cleanup.
import { beforeEach, describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'

import {
  CONTENTION_BASE_DELAY_MS,
  CONTENTION_MAX_DELAY_MS,
  HandoffContentionError,
  admitSessionResumeGeneration,
  requeueContendedHandoff,
  resetSessionResumeGenerations,
} from './handoff-admission'
import {
  HANDOFF_ADOPTION_LEASE_MS,
  acquireConversationHandoffAdoption,
  clearConversationHandedOffTurn,
  confirmConversationHandoffAdoption,
  confirmHandoffBeforeLoad,
  releaseConversationHandoffAdoption,
  releasePublishedHandoffAdoptions,
  resolveRefreshResumeFence,
  setSessionResumeFence,
  withHandoffAdoptionRenewal,
} from './handoff-turn-fence'
import {
  SESSION_RESUME_RANK_TTL_MS,
  evictSessionResumeGeneration,
  sessionResumeRankCount,
} from './resume-fence'

import type { AgentConversation, ConversationPreviewContext } from '@/lib/agent/db/shared'
import type { RuntimeHandoff } from '@/lib/claude-code-preview/runtime-handoff-store'

type Doc = {
  sessionId: string
  teamId: string
  userId: string
  claudeCodePreviewGeneration?: number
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
    if (key === '$and') {
      const clauses = value as Record<string, unknown>[]

      if (!clauses.every((clause) => matchesFilter(target, clause))) return false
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
        update: {
          $set?: Record<string, unknown>
          $unset?: Record<string, unknown>
          $inc?: Record<string, number>
        },
      ) => {
        const target = doc as Record<string, unknown> | null

        if (!target || !matchesFilter(target, filter)) {
          return Promise.resolve({ matchedCount: 0, modifiedCount: 0 })
        }
        for (const [k, v] of Object.entries(update.$set ?? {})) setPath(target, k, v)
        for (const [k, delta] of Object.entries(update.$inc ?? {})) {
          const prev = readPath(target, k)

          setPath(target, k, (typeof prev === 'number' ? prev : 0) + delta)
        }
        for (const k of Object.keys(update.$unset ?? {})) unsetPath(target, k)

        return Promise.resolve({ matchedCount: 1, modifiedCount: 1 })
      },
    }),
  }),
})

const noopClaim = () => {
  // no-op release for test double
}

const baseInput = {
  sessionId: 'conv-1',
  teamId: 'team-1',
  ownerUserId: 'owner-1',
  mode: 'handedOff' as const,
  turnKey: 'turn-1',
  turnOrigin: 'user' as const,
}

beforeEach(() => {
  resetSessionResumeGenerations()
  doc = {
    sessionId: 'conv-1',
    teamId: 'team-1',
    userId: 'owner-1',
    claudeCodePreviewGeneration: 1,
    claudeCodePreviewContext: { handedOffTurnKey: 'turn-1' },
  }
})

describe('handoff-turn-fence atomic lease lifecycle', () => {
  test('acquire refuses to overwrite an active unexpired adoption, then allows takeover after expiry', async () => {
    const t0 = new Date('2026-01-01T00:00:00.000Z')
    const tWithin = new Date(t0.getTime() + 20_000)
    const tExpired = new Date(t0.getTime() + HANDOFF_ADOPTION_LEASE_MS)

    expect(
      await acquireConversationHandoffAdoption({ ...baseInput, adoptionId: 'adopt-1', now: t0 }),
    ).toBe(true)
    expect(doc?.claudeCodePreviewContext?.handoffAdoptionId).toBe('adopt-1')
    expect(doc?.claudeCodePreviewContext?.handoffEpoch).toBe(1)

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

    // Re-acquire after explicit release succeeds, then terminal clear preserves monotonic handoffEpoch.
    expect(
      await acquireConversationHandoffAdoption({ ...baseInput, adoptionId: 'adopt-2', now: t0 }),
    ).toBe(true)
    await clearConversationHandedOffTurn('conv-1', 'team-1', 'turn-1', 'adopt-2')
    expect(doc?.claudeCodePreviewContext).toEqual({ handoffEpoch: 2 })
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

    // Without prior acquisition while turn is still valid, confirmation throws HandoffContentionError and releases claim once.
    await expect(
      confirmHandoffBeforeLoad({
        handoff,
        expectedMode: 'handedOff',
        adoptionId: 'adopt-missing',
        store: {
          getConversationBySessionId: () => Promise.resolve(doc as unknown as AgentConversation),
        },
        hasActiveRun: () => Promise.resolve(null),
        claimSessionRun: () => Promise.resolve(releaseClaim),
      }),
    ).rejects.toBeInstanceOf(HandoffContentionError)
    expect(released).toBe(1)

    // When the turn has been superseded, confirmation returns null and releases the claim.
    doc!.claudeCodePreviewContext = {}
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
    expect(released).toBe(2)
    doc!.claudeCodePreviewContext = { handedOffTurnKey: 'turn-1' }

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

  test('acquire transfers lease via previousAdoptionId for authorized re-handoff while blocking duplicates and stale generations', async () => {
    const t0 = new Date('2026-01-01T00:00:00.000Z')

    expect(
      await acquireConversationHandoffAdoption({
        ...baseInput,
        adoptionId: 'adopt-1',
        expectedGeneration: 1,
        now: t0,
      }),
    ).toBe(true)

    // Duplicate without previousAdoptionId is rejected.
    expect(
      await acquireConversationHandoffAdoption({
        ...baseInput,
        adoptionId: 'adopt-dup',
        expectedGeneration: 1,
        now: t0,
      }),
    ).toBe(false)

    // Authorized re-handoff carrying previousAdoptionId transfers ownership and bumps handoffEpoch atomically.
    expect(
      await acquireConversationHandoffAdoption({
        ...baseInput,
        adoptionId: 'adopt-2',
        previousAdoptionId: 'adopt-1',
        expectedGeneration: 1,
        now: t0,
      }),
    ).toBe(true)
    expect(doc?.claudeCodePreviewContext?.handoffAdoptionId).toBe('adopt-2')
    expect(doc?.claudeCodePreviewContext?.handoffEpoch).toBe(2)

    // Once a newer turn bumps claudeCodePreviewGeneration, stale expectedGeneration fails confirmation.
    doc!.claudeCodePreviewGeneration = 2
    expect(
      await confirmConversationHandoffAdoption({
        ...baseInput,
        adoptionId: 'adopt-2',
        expectedGeneration: 1,
        now: t0,
      }),
    ).toBe(false)
  })

  test('confirmHandoffBeforeLoad throws HandoffContentionError when claim is lost during confirmation or busy', async () => {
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

    await acquireConversationHandoffAdoption({ ...baseInput, adoptionId: 'adopt-live' })

    // Temporarily busy claim with valid turn binding -> HandoffContentionError (recoverable).
    await expect(
      confirmHandoffBeforeLoad({
        handoff,
        expectedMode: 'handedOff',
        adoptionId: 'adopt-live',
        store: {
          getConversationBySessionId: () => Promise.resolve(doc as unknown as AgentConversation),
        },
        hasActiveRun: () => Promise.resolve(null),
        claimSessionRun: () => Promise.resolve(null),
      }),
    ).rejects.toBeInstanceOf(HandoffContentionError)

    // Reservation lost while MongoDB confirm was in flight -> claim released + HandoffContentionError.
    let released = 0
    const lostClaim = Object.assign(
      () => {
        released++
      },
      { token: 'tok-lost', verify: () => Promise.resolve(false), isLost: () => true },
    )

    await expect(
      confirmHandoffBeforeLoad({
        handoff,
        expectedMode: 'handedOff',
        adoptionId: 'adopt-live',
        store: {
          getConversationBySessionId: () => Promise.resolve(doc as unknown as AgentConversation),
        },
        hasActiveRun: () => Promise.resolve(null),
        claimSessionRun: () => Promise.resolve(lostClaim),
      }),
    ).rejects.toBeInstanceOf(HandoffContentionError)
    expect(released).toBe(1)
  })

  test('requeueContendedHandoff applies bounded backoff and admitSessionResumeGeneration enforces monotonicity', async () => {
    const queued: RuntimeHandoff[] = []
    const now = 1_000_000
    const base: RuntimeHandoff = {
      teamId: 'team-1',
      conversationId: 'conv-1',
      ownerUserId: 'owner-1',
      actorUserId: 'actor-1',
      locale: 'en-US',
      at: now - 5_000,
    }

    expect(
      await requeueContendedHandoff(base, {
        maxAttempts: 3,
        maxAgeMs: 60_000,
        now,
        enqueue: (next) => {
          queued.push(next)

          return Promise.resolve(true)
        },
      }),
    ).toBe(true)
    expect(queued[0]).toMatchObject({ attempts: 1, retryAfter: now + CONTENTION_BASE_DELAY_MS })

    // If Redis enqueue fails (returns false), requeueContendedHandoff reports false and does not claim success.
    expect(
      await requeueContendedHandoff(base, {
        maxAttempts: 3,
        maxAgeMs: 60_000,
        now,
        enqueue: () => Promise.resolve(false),
      }),
    ).toBe(false)

    // Contention past maxAttempts but still inside maxAgeMs MUST keep requeueing (never ACK/drop!).
    let acks = 0

    expect(
      await requeueContendedHandoff(
        { ...base, attempts: 10 },
        {
          maxAttempts: 3,
          maxAgeMs: 60_000,
          now,
          enqueue: (next) => {
            queued.push(next)

            return Promise.resolve(true)
          },
          ack: () => {
            acks++

            return Promise.resolve(true)
          },
        },
      ),
    ).toBe(true)
    expect(acks).toBe(0)
    expect(queued).toHaveLength(2)
    expect(queued[1]).toMatchObject({ attempts: 11, retryAfter: now + CONTENTION_MAX_DELAY_MS })

    // Only once maxAgeMs is exceeded does contention exhaust and ACK.
    expect(
      await requeueContendedHandoff(
        { ...base, at: now - 60_000, attempts: 11 },
        {
          maxAttempts: 3,
          maxAgeMs: 60_000,
          now,
          enqueue: (next) => {
            queued.push(next)

            return Promise.resolve(true)
          },
          ack: () => {
            acks++

            return Promise.resolve(true)
          },
        },
      ),
    ).toBe(false)
    expect(acks).toBe(1)
    expect(queued).toHaveLength(2)

    // Monotonic session/resume (generation, handoffEpoch) admission enforces lexicographic ordering.
    expect(admitSessionResumeGeneration('team:conv:sess', 2, 1)).toBe(true)
    expect(admitSessionResumeGeneration('team:conv:sess', 2, 1)).toBe(true)
    expect(admitSessionResumeGeneration('team:conv:sess', 2, 0)).toBe(false)
    expect(admitSessionResumeGeneration('team:conv:sess', 2, 2)).toBe(true)
    expect(admitSessionResumeGeneration('team:conv:sess', 2, 1)).toBe(false)
    expect(admitSessionResumeGeneration('team:conv:sess', 1, 99)).toBe(false)
    expect(admitSessionResumeGeneration('team:conv:sess', 3, 0)).toBe(true)
  })

  test('resolveRefreshResumeFence resets handoffEpoch on generation change and preserves only within same generation', () => {
    const session = {}

    setSessionResumeFence(session, {
      generation: 1,
      handoffEpoch: 7,
      reservationToken: 'tok-gen1',
    })

    // Generation changed in MongoDB without a handoffEpoch yet -> MUST reset epoch to 0 and drop stale token
    // so subsequent legitimate handoffs (2, 1)..(2, 5) are never blocked by a stale (2, 7) refresh.
    expect(resolveRefreshResumeFence(session, 2)).toEqual({
      generation: 2,
      handoffEpoch: 0,
    })

    // Explicit DB epoch on the new generation is honored, still without carrying over gen-1 reservationToken.
    expect(resolveRefreshResumeFence(session, 2, 3)).toEqual({
      generation: 2,
      handoffEpoch: 3,
    })

    // Within the exact same generation (when DB has no handoffEpoch), cached epoch and token ARE reused.
    expect(resolveRefreshResumeFence(session, 1)).toEqual({
      generation: 1,
      handoffEpoch: 7,
      reservationToken: 'tok-gen1',
    })
  })

  test('confirmHandoffBeforeLoad throws HandoffContentionError on expired lease (not null) and withHandoffAdoptionRenewal keeps lease alive', async () => {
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
    const t0 = new Date(Date.now() - HANDOFF_ADOPTION_LEASE_MS - 1)

    await acquireConversationHandoffAdoption({
      ...baseInput,
      adoptionId: 'adopt-slow',
      expectedGeneration: 1,
      now: t0,
    })
    expect(doc?.claudeCodePreviewContext?.handoffEpoch).toBe(1)

    // Startup took 45,001 ms so MongoDB lease expired, but turn binding & generation are STILL valid ->
    // MUST throw HandoffContentionError (requeue) rather than returning null (which ACKs as skipped!).
    await expect(
      confirmHandoffBeforeLoad({
        handoff,
        expectedMode: 'handedOff',
        adoptionId: 'adopt-slow',
        expectedGeneration: 1,
        store: {
          getConversationBySessionId: () => Promise.resolve(doc as unknown as AgentConversation),
        },
        hasActiveRun: () => Promise.resolve(null),
        claimSessionRun: () => Promise.resolve(noopClaim),
      }),
    ).rejects.toBeInstanceOf(HandoffContentionError)

    // Once a newer generation supersedes the turn, confirmHandoffBeforeLoad returns null (genuinely skipped).
    doc!.claudeCodePreviewGeneration = 2
    expect(
      await confirmHandoffBeforeLoad({
        handoff,
        expectedMode: 'handedOff',
        adoptionId: 'adopt-slow',
        expectedGeneration: 1,
        store: {
          getConversationBySessionId: () => Promise.resolve(doc as unknown as AgentConversation),
        },
        hasActiveRun: () => Promise.resolve(null),
        claimSessionRun: () => Promise.resolve(noopClaim),
      }),
    ).toBeNull()

    // withHandoffAdoptionRenewal refreshes expiry while preserving adoptionId and handoffEpoch.
    doc!.claudeCodePreviewGeneration = 1
    const acquiredAt = new Date()

    await acquireConversationHandoffAdoption({
      ...baseInput,
      adoptionId: 'adopt-renew',
      expectedGeneration: 1,
      now: acquiredAt,
    })
    const epochBefore = doc?.claudeCodePreviewContext?.handoffEpoch
    let renewals = 0

    await withHandoffAdoptionRenewal(
      { ...baseInput, adoptionId: 'adopt-renew', expectedGeneration: 1 },
      async () => {
        await Bun.sleep(35)
      },
      async (renewInput) => {
        renewals++

        return confirmConversationHandoffAdoption(renewInput)
      },
      10,
    )
    expect(renewals).toBeGreaterThanOrEqual(1)
    expect(doc?.claudeCodePreviewContext?.handoffAdoptionId).toBe('adopt-renew')
    expect(doc?.claudeCodePreviewContext?.handoffEpoch).toBe(epochBefore)
  })

  test('renewal loss while pre-RPC verify is suspended aborts admission (requeue when turn valid, null when superseded)', async () => {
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

    await acquireConversationHandoffAdoption({
      ...baseInput,
      adoptionId: 'adopt-1',
      expectedGeneration: 1,
    })

    // Case 1: Adopter 2 takes over epoch 2 while Adopter 1 is paused inside final Redis verify ->
    // Adopter 1's renewal observes false, aborts signal, and admission throws HandoffContentionError (0 loadSession).
    let verifyEntered!: () => void
    let releaseVerify!: () => void
    const verifyInFlight = new Promise<void>((resolve) => {
      verifyEntered = resolve
    })
    const verifyGate = new Promise<void>((resolve) => {
      releaseVerify = resolve
    })
    const pausedClaim = Object.assign(
      () => {
        // no-op release
      },
      {
        token: 'tok-e1',
        verify: async () => {
          verifyEntered()
          await verifyGate

          return true
        },
      },
    )
    let loadCalls = 0
    let confirmCalls = 0

    await expect(
      withHandoffAdoptionRenewal(
        { ...baseInput, adoptionId: 'adopt-1', expectedGeneration: 1 },
        async (renewal) => {
          const promise = confirmHandoffBeforeLoad({
            handoff,
            expectedMode: 'handedOff',
            adoptionId: 'adopt-1',
            expectedGeneration: 1,
            renewal,
            store: {
              getConversationBySessionId: () =>
                Promise.resolve(doc as unknown as AgentConversation),
              confirmConversationHandoffAdoption: async (in1) => {
                confirmCalls++

                return confirmConversationHandoffAdoption(in1)
              },
            },
            hasActiveRun: () => Promise.resolve(null),
            claimSessionRun: () => Promise.resolve(pausedClaim),
          })

          await verifyInFlight
          // Adopter 2 acquires epoch 2 while Adopter 1's verify() is suspended.
          expect(
            await acquireConversationHandoffAdoption({
              ...baseInput,
              adoptionId: 'adopt-2',
              previousAdoptionId: 'adopt-1',
              expectedGeneration: 1,
            }),
          ).toBe(true)
          expect(doc?.claudeCodePreviewContext?.handoffEpoch).toBe(2)

          // Wait for renewal timer to detect loss and abort signal.
          for (let i = 0; i < 50 && !renewal.signal.aborted; i++) await Bun.sleep(5)
          expect(renewal.isLost()).toBe(true)
          expect(renewal.signal.aborted).toBe(true)

          releaseVerify()
          const fence = await promise

          if (fence) loadCalls++
        },
        confirmConversationHandoffAdoption,
        5,
      ),
    ).rejects.toBeInstanceOf(HandoffContentionError)
    expect(confirmCalls).toBe(1)
    expect(loadCalls).toBe(0)

    // Case 2: If turn/generation was superseded while paused in verify, admission returns null (skipped, 0 loadSession).
    doc!.claudeCodePreviewGeneration = 1
    doc!.claudeCodePreviewContext = { handedOffTurnKey: 'turn-1' }
    await acquireConversationHandoffAdoption({
      ...baseInput,
      adoptionId: 'adopt-3',
      expectedGeneration: 1,
    })
    let verifyEntered2!: () => void
    let releaseVerify2!: () => void
    const verifyInFlight2 = new Promise<void>((resolve) => {
      verifyEntered2 = resolve
    })
    const verifyGate2 = new Promise<void>((resolve) => {
      releaseVerify2 = resolve
    })
    const pausedClaim2 = Object.assign(
      () => {
        // no-op release
      },
      {
        token: 'tok-e3',
        verify: async () => {
          verifyEntered2()
          await verifyGate2

          return true
        },
      },
    )

    const res2 = await withHandoffAdoptionRenewal(
      { ...baseInput, adoptionId: 'adopt-3', expectedGeneration: 1 },
      async (renewal) => {
        const promise = confirmHandoffBeforeLoad({
          handoff,
          expectedMode: 'handedOff',
          adoptionId: 'adopt-3',
          expectedGeneration: 1,
          renewal,
          store: {
            getConversationBySessionId: () => Promise.resolve(doc as unknown as AgentConversation),
          },
          hasActiveRun: () => Promise.resolve(null),
          claimSessionRun: () => Promise.resolve(pausedClaim2),
        })

        await verifyInFlight2
        doc!.claudeCodePreviewGeneration = 2
        for (let i = 0; i < 50 && !renewal.signal.aborted; i++) await Bun.sleep(5)
        expect(renewal.signal.aborted).toBe(true)
        releaseVerify2()

        return promise
      },
      confirmConversationHandoffAdoption,
      5,
    )

    expect(res2).toBeNull()

    // Case 3: If renewal confirm() rejects/throws while pre-RPC verify is suspended, renewer MUST abort
    // (0 loadSession calls) and throw HandoffContentionError when turn & generation remain valid.
    doc!.claudeCodePreviewGeneration = 1
    doc!.claudeCodePreviewContext = { handedOffTurnKey: 'turn-1' }
    await acquireConversationHandoffAdoption({
      ...baseInput,
      adoptionId: 'adopt-4',
      expectedGeneration: 1,
    })
    let verifyEntered3!: () => void
    let releaseVerify3!: () => void
    const verifyInFlight3 = new Promise<void>((resolve) => {
      verifyEntered3 = resolve
    })
    const verifyGate3 = new Promise<void>((resolve) => {
      releaseVerify3 = resolve
    })
    const pausedClaim3 = Object.assign(
      () => {
        // no-op release
      },
      {
        token: 'tok-e4',
        verify: async () => {
          verifyEntered3()
          await verifyGate3

          return true
        },
      },
    )
    let loadCalls3 = 0

    await expect(
      withHandoffAdoptionRenewal(
        { ...baseInput, adoptionId: 'adopt-4', expectedGeneration: 1 },
        async (renewal) => {
          const promise = confirmHandoffBeforeLoad({
            handoff,
            expectedMode: 'handedOff',
            adoptionId: 'adopt-4',
            expectedGeneration: 1,
            renewal,
            store: {
              getConversationBySessionId: () =>
                Promise.resolve(doc as unknown as AgentConversation),
            },
            hasActiveRun: () => Promise.resolve(null),
            claimSessionRun: () => Promise.resolve(pausedClaim3),
          })

          await verifyInFlight3
          for (let i = 0; i < 50 && !renewal.signal.aborted; i++) await Bun.sleep(5)
          expect(renewal.isLost()).toBe(true)
          expect(renewal.signal.aborted).toBe(true)
          releaseVerify3()
          const fence = await promise

          if (fence) loadCalls3++
        },
        () => Promise.reject(new Error('transient MongoDB timeout during renewal')),
        5,
      ),
    ).rejects.toBeInstanceOf(HandoffContentionError)
    expect(loadCalls3).toBe(0)
  })

  test('sessionResumeRanks enforces LRU cap and TTL expiry while protecting active sessions', () => {
    resetSessionResumeGenerations()
    const t0 = 1_000_000

    expect(admitSessionResumeGeneration('s-1', 2, 1, { now: t0, maxEntries: 2 })).toBe(true)
    expect(admitSessionResumeGeneration('s-2', 1, 0, { now: t0 + 1, maxEntries: 2 })).toBe(true)
    expect(sessionResumeRankCount()).toBe(2)

    // Defending s-1 against a stale retry refreshes its LRU recency so s-2 is evicted instead of s-1.
    expect(admitSessionResumeGeneration('s-1', 1, 0, { now: t0 + 2, maxEntries: 2 })).toBe(false)
    expect(admitSessionResumeGeneration('s-3', 1, 0, { now: t0 + 3, maxEntries: 2 })).toBe(true)
    expect(sessionResumeRankCount()).toBe(2)
    expect(admitSessionResumeGeneration('s-1', 1, 9, { now: t0 + 4, maxEntries: 2 })).toBe(false)

    // Explicit eviction removes a closed session immediately.
    evictSessionResumeGeneration('s-3')
    expect(sessionResumeRankCount()).toBe(1)

    // Entries idle past SESSION_RESUME_RANK_TTL_MS expire on the next admission.
    const expiredAt = t0 + SESSION_RESUME_RANK_TTL_MS + 100

    expect(admitSessionResumeGeneration('s-4', 1, 0, { now: expiredAt, maxEntries: 2 })).toBe(true)
    expect(sessionResumeRankCount()).toBe(1)
  })
})
