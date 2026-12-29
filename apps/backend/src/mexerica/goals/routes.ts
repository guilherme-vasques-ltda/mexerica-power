import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { agentCallerOf } from '../trigger-guard'

import {
  changeGoal,
  checkGoal,
  createGoal,
  findGoal,
  goalAccess,
  goalView,
  sourcesForGoal,
} from './service'
import { goals } from './store'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const number = z.number().int().min(0).max(1_000_000)
const timeZone = z
  .string()
  .max(64)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value })

      return true
    } catch {
      return false
    }
  })
const launch = zv(
  'json',
  z
    .object({
      sessionId: z.string().min(1).max(200),
      title: z.string().trim().min(1).max(120),
      source: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('manual') }).strict(),
        z.object({ kind: z.literal('overdue'), listId: z.string().min(1).max(80) }).strict(),
      ]),
      direction: z.enum(['at_most', 'at_least']),
      target: number,
      timeZone,
      cadenceMinutes: z.union([z.literal(60), z.literal(1440)]),
      deadlineAt: z
        .string()
        .datetime({ offset: true })
        .transform((value) => new Date(value)),
    })
    .strict(),
)
const command = zv(
  'json',
  z.discriminatedUnion('action', [
    z.object({ action: z.literal('check'), value: number.optional() }).strict(),
    z
      .object({
        action: z.literal('change'),
        revision: z.number().int().min(1),
        target: number.optional(),
        status: z.enum(['paused', 'active', 'closed']).optional(),
      })
      .strict(),
    z.object({ action: z.literal('remove') }).strict(),
  ]),
)

export function createGoalRoutes() {
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  const owner = (c: { get: (key: 'userId' | 'teamId') => string }) => ({
    userId: c.get('userId'),
    teamId: c.get('teamId'),
  })

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (
      agentCallerOf(c as never).agentCaller ||
      c.get('cliToken') ||
      !c.get('sessionId') ||
      c.get('previewConversationOwnerUserId') ||
      !(await goalAccess(owner(c)))
    ) {
      throw new AppError(404, 'not_found', 'Goals are not available')
    }
    await next()
  })
  app.get('/', async (c) => {
    const scope = owner(c)
    const [rows, sources] = await Promise.all([
      goals().find(scope).sort({ createdAt: -1 }).limit(20).toArray(),
      sourcesForGoal(scope).catch(() => []),
    ])

    return c.json({ goals: rows.map(goalView), sources })
  })
  const small = bodyLimit({ maxSize: 4096 })

  app.post('/', small, launch, async (c) =>
    c.json(goalView(await createGoal(owner(c), c.req.valid('json'), new Date())), 201),
  )
  app.post('/:goalId', small, command, async (c) => {
    const scope = owner(c)
    const row = await findGoal(scope, c.req.param('goalId'))
    const payload = c.req.valid('json')
    const now = new Date()

    if (
      payload.action === 'check' &&
      payload.value !== undefined &&
      (row.status !== 'active' || row.source.kind !== 'manual' || now >= row.deadlineAt)
    )
      throw new AppError(409, 'conflict', 'This goal changed. Reload and try again.')

    if (payload.action === 'remove') {
      await goals().deleteOne({ ...scope, _id: row._id })

      return c.json({ removed: true })
    }

    return c.json(
      goalView(
        payload.action === 'check'
          ? await checkGoal(row, now, payload.value)
          : await changeGoal(row, payload.revision, payload, now),
      ),
    )
  })

  return app
}
