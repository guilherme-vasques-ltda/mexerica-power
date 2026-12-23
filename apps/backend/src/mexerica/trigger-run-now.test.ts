// The owner's "Run now" (MEP-1780): one press is one run, a refusal reaches the person, and
// callers that send no press id keep working as before.
import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useTriggerExecutor } from '@/lib/test/doubles/trigger-executor'

const OWNER = new ObjectId().toHexString()
const OTHER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const triggerId = new ObjectId()
const PRESS = 'press-0001'
const fired: { via: 'execute' | 'fire'; kind: string; fireId?: string }[] = []
let refusal: Error | undefined
let stored: Record<string, unknown> & { runNowRequests?: string[] }

useIdentity({ getTeamMembership: async () => ({ role: 'MEMBER' }) as never })
useTriggerExecutor({
  executeTrigger: async (_trigger, _payload, options) => {
    fired.push({ via: 'execute', kind: options.runKind })

    return 'task'
  },
  fireTrigger: async (_trigger, _payload, options) => {
    if (refusal) throw refusal
    fired.push({ via: 'fire', kind: options.runKind, fireId: options.fireId })

    return { sessionId: 'task', run: Promise.reject(new Error('the turn failed later')) }
  },
})
useDb({
  db: () =>
    ({
      collection: (name: string) => ({
        findOne: async () =>
          name === 'agent_triggers'
            ? stored
            : name === 'agent_conversations'
              ? { sessionId: 'task', userId: OWNER, teamId: TEAM }
              : null,
        updateOne: async (
          filter: { runNowRequests?: { $ne: string } },
          update: {
            $push?: { runNowRequests: { $each: string[] } }
            $pull?: { runNowRequests: string }
          },
        ) => {
          const seen = stored.runNowRequests ?? []

          if (filter.runNowRequests && seen.includes(filter.runNowRequests.$ne))
            return { modifiedCount: 0 }
          stored.runNowRequests = update.$push
            ? [...seen, ...update.$push.runNowRequests.$each]
            : seen.filter((id) => id !== update.$pull?.runNowRequests)

          return { modifiedCount: 1 }
        },
      }),
    }) as never,
})

const { testFireTrigger } = await import('@/lib/agent/trigger-service/test-fire')
const { serializeTrigger } = await import('@/lib/agent/trigger-service/shared')
const { parseRunRequestId } = await import('./trigger-run-now')

const owner = { userId: OWNER, teamId: TEAM }
const press = (actor: Parameters<typeof testFireTrigger>[1] = owner, id?: string) =>
  testFireTrigger(triggerId.toHexString(), actor, undefined, id)
const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: { status?: number; code?: string }) => `${error.status} ${error.code}`,
  )

beforeEach(() => {
  fired.length = 0
  refusal = undefined
  stored = {
    _id: triggerId,
    userId: OWNER,
    teamId: TEAM,
    name: 'Resumo',
    triggerType: 'cron',
    targetSessionId: 'task',
    messageTemplate: 'x',
    enabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  }
})

describe('one press is one run', () => {
  test('two requests of the same press run once, and the second says so', async () => {
    const answers = await Promise.all([press(owner, PRESS), press(owner, PRESS)])

    expect(fired).toEqual([{ via: 'fire', kind: 'manual', fireId: PRESS }])
    expect(answers).toEqual([{ name: 'Resumo' }, { name: 'Resumo', duplicate: true }])
  })

  test('two presses run twice', async () => {
    await press(owner, PRESS)
    await press(owner, 'press-0002')
    expect(fired).toHaveLength(2)
  })

  test('without a press id each call runs, as before', async () => {
    expect(await press()).toEqual({ name: 'Resumo' })
    expect(await press()).toEqual({ name: 'Resumo' })
    expect(fired.map(({ via }) => via)).toEqual(['execute', 'execute'])
    expect(stored.runNowRequests).toBeUndefined()
  })
})

describe('a run that cannot start', () => {
  test('is refused to the person, and the same press may be tried again', async () => {
    refusal = new AppError(409, 'trigger_target_session_archived', 'archived')
    expect(await codeOf(press(owner, PRESS))).toBe('409 trigger_target_session_archived')
    expect(fired).toEqual([])

    refusal = undefined
    expect(await press(owner, PRESS)).toEqual({ name: 'Resumo' })
    expect(fired).toHaveLength(1)
  })

  test('someone who does not own it, and a Bot, are refused and use up no press', async () => {
    expect(await codeOf(press({ userId: OTHER, teamId: TEAM }, PRESS))).toStartWith('403 ')
    expect(await codeOf(press({ ...owner, sessionId: 'bot' }, PRESS))).toStartWith('403 ')
    expect(fired).toEqual([])
    expect(stored.runNowRequests).toBeUndefined()
  })
})

test('a press id is short and plain, and is never sent to the apps', () => {
  expect(parseRunRequestId(undefined)).toBeUndefined()
  expect(parseRunRequestId(crypto.randomUUID())).toHaveLength(36)
  for (const bad of ['short', 'x'.repeat(65), 'has space', 7, null, { $ne: 1 }])
    expect(() => parseRunRequestId(bad)).toThrow('requestId')
  expect(serializeTrigger({ ...stored, runNowRequests: [PRESS] } as never)).not.toHaveProperty(
    'runNowRequests',
  )
})
