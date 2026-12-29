// Mexerica (MEP-902): regression tests verifying continueAfterInterruption acquires the session run claim.
import { beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { claimAgentRunForSession } from '@/lib/agent/run-admission'
import * as executionState from '@/lib/claude-code-preview/session-execution-state'
import { useDb } from '@/lib/test/doubles/db'
import { useRedis } from '@/lib/test/doubles/redis'
import { runPrewarm } from '@/mexerica/model-config/prewarm'
import { admitChatPost } from '@/routes/agent/chat-post-admission'

import type { AgentConversation } from '@/lib/agent/db'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'

const OWNER = 'owner-continue'
const SESSION = 'conv-continue-1'
const TEAM = 'team-continue'

const v2IdleSnapshot: SessionExecutionState = {
  schemaVersion: 2,
  state: 'idle',
  phase: 'idle',
  epoch: 'epoch-1',
  revision: 1,
  label: 'Ready',
  tools: [],
  actions: { send: true, cancel: false, steer: false },
}

const reservationKeys = new Map<string, string>()

useRedis({
  redisEnabled: () => true,
  withRedis: (op) =>
    op({
      hmget: () => Promise.resolve([null, null, null, null]),
      get: () => Promise.resolve(null),
      set: (key: string, value: string, ...args: unknown[]) => {
        if (args.includes('NX')) {
          if (reservationKeys.has(key)) return Promise.resolve(null)
          reservationKeys.set(key, value)
        }

        return Promise.resolve('OK')
      },
      eval: (script: string, _count: number, key: string, token: string) => {
        if (script.includes("'DEL'")) {
          return Promise.resolve(
            reservationKeys.get(key) === token && reservationKeys.delete(key) ? 1 : 0,
          )
        }
        if (script.includes("'EXPIRE'")) {
          return Promise.resolve(reservationKeys.get(key) === token ? 1 : 0)
        }

        return Promise.resolve(0)
      },
    } as never),
})

useDb({
  db: () => ({
    collection: () => ({
      findOne: () => Promise.resolve(null),
    }),
  }),
})

const conversation = {
  sessionId: SESSION,
  teamId: TEAM,
  userId: OWNER,
  claudeCodePreview: { openabSessionId: 'sess_v2', runtimeUrl: 'wss://runtime.invalid/acp' },
} as unknown as AgentConversation

function continueParams() {
  return {
    requestId: 'req-continue',
    userId: OWNER,
    runOwnerUserId: OWNER,
    sessionId: SESSION,
    teamId: TEAM,
    streamId: 'stream-continue',
    readOnlyResume: false,
    conversation,
    clientView: [
      { id: 'u1', role: 'user' as const, parts: [{ type: 'text' as const, text: 'continue' }] },
    ],
    credentialAccess: undefined,
    body: {
      id: SESSION,
      teamId: TEAM,
      continueAfterInterruption: true,
      messages: [
        { id: 'u1', role: 'user' as const, parts: [{ type: 'text' as const, text: 'continue' }] },
      ],
    },
    context: {
      teamId: TEAM,
      locale: 'en-US',
      currentUrl: null,
      localTools: false,
      secretCard: false,
      isInApp: true,
      agentOrigin: 'user' as const,
    },
  }
}

beforeEach(() => {
  reservationKeys.clear()
})

describe('admitChatPost continueAfterInterruption reservation serialization', () => {
  test('blocks continueAfterInterruption under v2 snapshot while a handoff reservation is held, then admits after release', async () => {
    const stateSpy = spyOn(executionState, 'conversationExecutionState').mockResolvedValue(
      v2IdleSnapshot,
    )

    try {
      // Simulate an in-flight handoff confirm holding the owner's session reservation.
      const releaseHandoff = await claimAgentRunForSession(OWNER, SESSION)

      expect(releaseHandoff).not.toBeNull()
      expect(reservationKeys.size).toBe(1)

      // Under v2 snapshot, continueAfterInterruption MUST NOT bypass claimAgentRunForSession.
      await expect(admitChatPost(continueParams(), undefined, false)).rejects.toMatchObject({
        status: 409,
      })

      // Once the handoff releases its reservation, continueAfterInterruption acquires its own claim.
      releaseHandoff?.()
      await new Promise((resolve) => setTimeout(resolve, 0))

      const admitted = await admitChatPost(continueParams(), undefined, false)

      expect(admitted).not.toBeInstanceOf(Response)
      if (admitted instanceof Response) throw new Error('expected admission object')

      expect(admitted.releaseAgentRunClaim).toBeFunction()
      // While the continuation holds the claim, a concurrent handoff cannot claim the session.
      expect(await claimAgentRunForSession(OWNER, SESSION)).toBeNull()
      admitted.releaseAgentRunClaim?.()
    } finally {
      stateSpy.mockRestore()
    }
  })
})

test('a send during a prewarm asks if the agent is free only once the prewarm ended', async () => {
  const readState = spyOn(executionState, 'conversationExecutionState').mockResolvedValue(
    v2IdleSnapshot,
  )
  const { promise, resolve: end } = Promise.withResolvers<void>()

  try {
    runPrewarm(SESSION, () => promise)
    const admitted = admitChatPost(continueParams(), undefined, false)

    await Bun.sleep(10)
    expect(readState).not.toHaveBeenCalled()
    end()
    const result = await admitted

    expect(readState).toHaveBeenCalledTimes(1)
    if (!(result instanceof Response)) result.releaseAgentRunClaim?.()
  } finally {
    end()
    readState.mockRestore()
  }
})
