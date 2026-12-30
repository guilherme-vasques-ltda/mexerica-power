// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { fromSignedInApp } from '@/mexerica/berga/guard'
import {
  ownedQuotaConversation,
  quotaScheduleConversation,
} from '@/mexerica/quota-schedule/conversation'
import { readScheduleQuota } from '@/mexerica/quota-schedule/quota'
import {
  addQuotaSchedule,
  assertSameQuotaText,
  cancelQuotaSchedule,
  dismissQuotaSchedule,
  quotaScheduleId,
  quotaSchedules,
  scheduleView,
} from '@/mexerica/quota-schedule/store'

import { parseWithSchema } from './api-route'
import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

const path = '/conversations/:sessionId/quota-schedules'
const id = z.string().regex(/^[\w-]{1,128}$/)
const dismissable = z.enum(['sent', 'failed', 'uncertain']).optional()
const request = z
  .object({
    messageId: id,
    text: z
      .string()
      .trim()
      .min(1)
      .max(60_000)
      .refine((text) => !text.startsWith('/')),
    offer: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict()

async function scopeOf(c: Context<{ Variables: AuthVariables }>) {
  if (!fromSignedInApp(c)) throw new AppError(403, 'forbidden', 'Sign in to schedule a message.')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId) throw new AppError(404, 'not_found', 'Conversation not found')
  const scope = { teamId, sessionId: c.req.param('sessionId') ?? '', actorUserId: c.get('userId') }

  if (!(await ownedQuotaConversation(scope)))
    throw new AppError(404, 'not_found', 'Conversation not found')
  c.header('Cache-Control', 'private, no-store')

  return scope
}

async function currentOffer(scope: Awaited<ReturnType<typeof scopeOf>>) {
  if (!config.mexericaQuotaSchedule) return null
  const conversation = await quotaScheduleConversation(scope)

  if (!conversation) return null
  const now = new Date()
  const reading = await readScheduleQuota(scope.teamId, conversation, now)

  if (!reading?.nextReset || !reading.basis) return null
  const { account, runtime, nextReset, basis } = reading
  const offer = createHash('sha256')
    .update(
      JSON.stringify([
        scope.teamId,
        scope.sessionId,
        scope.actorUserId,
        runtime,
        account,
        basis.id,
        nextReset,
      ]),
    )
    .digest('hex')

  return { offer, resetAt: nextReset, binding: { account, runtime }, window: basis }
}

export const quotaScheduleRoutes = new Hono<{ Variables: AuthVariables }>()

quotaScheduleRoutes.get(path, async (c) => {
  const scope = await scopeOf(c)
  const items = await quotaSchedules()
    .find({ ...scope, hidden: { $ne: true }, status: { $ne: 'cancelled' } })
    .sort({ active: -1, resetAt: -1 })
    .limit(10)
    .toArray()
  const time = items.some((item) => item.active) ? null : await currentOffer(scope)

  return c.json({
    items: items.map(scheduleView),
    offer: time && { token: time.offer, resetAt: time.resetAt },
  })
})

quotaScheduleRoutes.post(path, async (c) => {
  const scope = await scopeOf(c)
  const { messageId, text, offer } = parseWithSchema(
    request,
    await c.req.json().catch(() => null),
    'invalid_request',
  )
  const existing = await quotaSchedules().findOne({ _id: quotaScheduleId(scope, messageId) })

  if (existing) {
    assertSameQuotaText(existing, text)

    return c.json(scheduleView(existing), 202)
  }
  const time = await currentOffer(scope)

  if (!time || time.offer !== offer)
    throw new AppError(
      409,
      'quota_schedule_changed',
      'The usage limit changed. Check the new time.',
    )
  const locale = (c.req.header('X-Atlas-Locale') ?? 'en-US').slice(0, 32)
  const saved = await addQuotaSchedule(
    scope,
    { messageId, text, locale },
    time.binding,
    time.resetAt,
    time.window,
  )

  return c.json(scheduleView(saved), 202)
})

quotaScheduleRoutes.delete(`${path}/:messageId`, async (c) => {
  const scope = await scopeOf(c)
  const messageId = parseWithSchema(id, c.req.param('messageId'), 'invalid_request')
  const status = parseWithSchema(dismissable, c.req.query('dismiss'), 'invalid_request')
  const changed = status
    ? await dismissQuotaSchedule(scope, messageId, status)
    : await cancelQuotaSchedule(scope, messageId)

  if (!changed)
    throw new AppError(
      409,
      'quota_schedule_changed',
      'The scheduled message changed. Check its status.',
    )

  return c.json({ ok: true })
})

agent.route('/', quotaScheduleRoutes)
