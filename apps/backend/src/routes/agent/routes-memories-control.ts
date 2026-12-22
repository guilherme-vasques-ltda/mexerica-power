// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import {
  controls,
  preferences,
  semanticStatus,
  shelfLife,
  updatePreferences,
} from '@/lib/agent/memory-slots/controls'
import { AppError } from '@/lib/errors'

import { agent } from './router'
import { resolveVerifiedTeamId } from './team-scope'

import type { ControlViewer } from '@/lib/agent/memory-slots/types-records'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Request = Context<{ Variables: AuthVariables }>
const revision = z.number().int().nonnegative().safe()
const toggle = z.object({ id: z.string().trim().min(1).max(200), enabled: z.boolean() }).strict()
const patch = z
  .object({
    revision,
    paused: z.boolean().optional(),
    reviewEnabled: z.boolean().optional(),
    ignoreSource: toggle.optional(),
    temporaryTask: toggle.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 1)
const change = z.discriminatedUnion('action', [
  z
    .object({ revision, action: z.literal('correct'), text: z.string().trim().min(1).max(2000) })
    .strict(),
  z
    .object({
      revision,
      action: z.literal('validity'),
      validUntil: z.string().datetime().nullable(),
    })
    .strict(),
  z
    .object({
      revision,
      action: z.literal('feedback'),
      feedback: z.enum(['useful', 'wrong']).nullable(),
    })
    .strict(),
  z.object({ revision, action: z.literal('forget') }).strict(),
])
const decision = z.object({ revision, action: z.enum(['accept', 'dismiss']) }).strict()

async function owner(c: Request) {
  if (!c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
    throw new AppError(403, 'forbidden', 'Sign in to manage your memories')
  const teamId = await resolveVerifiedTeamId(c, c.req.query('teamId'))

  if (!teamId) throw new AppError(403, 'forbidden', 'Select a team you belong to')

  return { userId: c.get('userId'), teamId: teamId.toLowerCase() }
}
async function viewer(c: Request): Promise<ControlViewer> {
  const scope = c.req.query('scope')

  if (scope !== 'personal' && scope !== 'team')
    throw new AppError(400, 'invalid_request', 'Select a memory scope')

  return {
    ...(await owner(c)),
    scope,
    memoryId: c.req.param('memoryId') ?? '',
  }
}
async function body<T>(c: Request, schema: z.ZodType<T>) {
  const result = schema.safeParse(await c.req.json().catch(() => null))

  if (!result.success) throw new AppError(400, 'invalid_request', 'Invalid memory change')

  return result.data
}

agent.get('/memory-settings', async (c) =>
  c.json({
    ...(await preferences(await owner(c))),
    semantic: { status: semanticStatus() },
    shelfLife: shelfLife(),
  }),
)
agent.put('/memory-settings', async (c) =>
  c.json(await updatePreferences(await owner(c), await body(c, patch))),
)
agent.get('/memories/:memoryId/history', async (c) =>
  c.json({ history: await controls().history(await viewer(c)) }),
)
agent.post('/memories/:memoryId/manage', async (c) => {
  await controls().manage(await viewer(c), await body(c, change))

  return c.json({ ok: true })
})
agent.get('/memory-reviews', async (c) =>
  c.json({ items: await controls().reviews(await owner(c)) }),
)
agent.post('/memory-reviews/:id', async (c) => {
  const account = await owner(c)
  const { revision: expected, action } = await body(c, decision)
  const outcome = await controls().decide(account, c.req.param('id'), expected, action)

  return c.json({ ok: true, outcome })
})
