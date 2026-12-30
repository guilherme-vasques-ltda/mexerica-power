import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { quotaScheduleRoutes } from '@/routes/agent/routes-quota-schedule'

import {
  addQuotaSchedule,
  cancelQuotaSchedule,
  claimQuotaSchedule,
  dismissQuotaSchedule,
  markQuotaDispatching,
  quotaSchedules,
} from './store'
import { tryQuotaSchedule } from './worker'

import type { Schedule } from './store'
import type { ScheduledSend } from './worker'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { AuthVariables } from '@/middleware/auth'

const teamId = new ObjectId().toHexString()
const reset = new Date(Date.now() - 60_000)
const now = new Date()
const binding = { account: 'model-account', runtime: 'local-owner-machine' }
const window = { id: 'primary', usedPercent: 80 }
const input = { messageId: 'message', text: 'A request to run after renewal', locale: 'en-US' }
const scope = () => ({ teamId, sessionId: randomUUID(), actorUserId: 'member' })
const lookup = (schedule: Schedule) => quotaSchedules().findOne({ _id: schedule._id })

useIdentity({ getTeamMembership: async () => ({ role: 'member' }) as never })

describe.skipIf(!process.env.TEST_MONGODB_URI)('quota schedule persistence', () => {
  beforeAll(async () => {
    await connectDb()
  })
  afterAll(async () => {
    await quotaSchedules().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId })
    await closeDb()
  })

  test('a retry keeps the same intent and a second active message is refused', async () => {
    const target = scope()
    const first = await addQuotaSchedule(target, input, binding, reset, window)

    expect(await addQuotaSchedule(target, input, binding, reset, window)).toEqual(first)
    await expect(
      addQuotaSchedule(target, { ...input, text: 'new text' }, binding, reset, window),
    ).rejects.toThrow()
    await expect(
      addQuotaSchedule(target, { ...input, messageId: 'another' }, binding, reset, window),
    ).rejects.toThrow()
    expect(
      await cancelQuotaSchedule({ ...target, actorUserId: 'another member' }, input.messageId),
    ).toBe(false)
    expect(await cancelQuotaSchedule(target, input.messageId)).toBe(true)
    expect((await addQuotaSchedule(target, input, binding, reset, window)).status).toBe('cancelled')
    await expect(
      addQuotaSchedule(target, { ...input, text: 'new text after cancel' }, binding, reset, window),
    ).rejects.toThrow()
  })

  test('only one replica claims; a cancellation stops the attempt before the dispatch fence', async () => {
    const target = scope()
    const first = await addQuotaSchedule(target, input, binding, reset, window)
    const claims = await Promise.all([
      claimQuotaSchedule(first, now),
      claimQuotaSchedule(first, now),
    ])
    const [claimed] = claims.filter(Boolean)

    expect(claims.filter(Boolean)).toHaveLength(1)
    expect(await cancelQuotaSchedule(target, input.messageId)).toBe(true)
    expect(await markQuotaDispatching(claimed!, now)).toBe(false)
  })

  test('list and replay require current access even when the requester originally scheduled it', async () => {
    const target = scope()
    const { sessionId, actorUserId } = target
    const app = new Hono<{ Variables: AuthVariables }>()

    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      c.set('userId', actorUserId)
      c.set('sessionId', 'signed-in')
      await next()
    })
    app.route('/', quotaScheduleRoutes)
    await agentConversations().insertOne({
      sessionId,
      userId: actorUserId,
      teamId,
      title: 'Conversation',
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
    })
    await addQuotaSchedule(target, input, binding, reset, window)
    const url = `/conversations/${sessionId}/quota-schedules?teamId=${teamId}`
    const replay = () =>
      app.request(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          messageId: input.messageId,
          text: input.text,
          offer: 'a'.repeat(64),
        }),
      })

    expect(await (await app.request(url)).text()).toContain(input.text)
    expect((await replay()).status).toBe(202)
    await agentConversations().updateOne({ sessionId, teamId }, { $set: { userId: 'new-owner' } })
    for (const response of [await app.request(url), await replay()]) {
      expect(response.status).toBe(404)
      expect(await response.text()).not.toContain(input.text)
    }
  })

  test('urgent queue runs first; an uncertain dispatch is never replayed', async () => {
    const target = scope()
    const first = await addQuotaSchedule(target, input, binding, reset, window)
    const conversation = { runtimeId: binding.runtime } as AgentConversation
    let attempts = 0
    let confirm: ScheduledSend['accepted'] | undefined
    let ordinaryWaiting = true
    let clock = now
    const deps = {
      clock: () => clock,
      getConversation: async () => conversation,
      readQuota: async () => ({
        ...binding,
        reset: 'ready' as const,
        observedAt: now,
        nextReset: null,
        basis: null,
        windows: [{ ...window, label: '5-hour', usedPercent: 2, resetsAt: null }],
      }),
      stored: async () => false,
      claimSession: async () => () => {},
      ordinaryWaiting: async () => ordinaryWaiting,
    }

    await tryQuotaSchedule(
      first,
      async () => {
        attempts++
      },
      deps,
    )
    expect(attempts).toBe(0)
    expect((await lookup(first))?.status).toBe('waiting')
    ordinaryWaiting = false
    const waiting = (await lookup(first))!

    clock = waiting.checkAt
    await tryQuotaSchedule(
      waiting,
      async (_conversation, _schedule, release, send) => {
        if (await send.authorize(binding.runtime)) {
          attempts++
          confirm = send.accepted
        }
        release()
      },
      deps,
    )
    expect(attempts).toBe(1)
    expect(await cancelQuotaSchedule(target, input.messageId)).toBe(false)
    const dispatching = (await lookup(first))!

    clock = dispatching.checkAt
    await tryQuotaSchedule(
      dispatching,
      async () => {
        attempts++
      },
      deps,
    )
    expect(attempts).toBe(1)
    expect((await lookup(first))?.status).toBe('uncertain')
    expect(await cancelQuotaSchedule(target, input.messageId)).toBe(false)
    expect((await lookup(first))?.text).toBe(input.text)
    await confirm?.()
    expect((await lookup(first))?.status).toBe('sent')
    expect((await lookup(first))?.text).toBeUndefined()
    expect(await cancelQuotaSchedule(target, input.messageId)).toBe(false)
    expect(await dismissQuotaSchedule(target, input.messageId, 'uncertain')).toBe(false)
    expect(await dismissQuotaSchedule(target, input.messageId, 'sent')).toBe(true)
  })
})
