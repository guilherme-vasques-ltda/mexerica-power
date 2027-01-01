// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import {
  checks,
  controls,
  memoryConnections,
  memoryModelOptions,
  memoryModelSelection,
  ownSelection,
  preferences,
  semanticStatus,
  shelfLife,
  updatePreferences,
} from '@/lib/agent/memory-slots/controls'
import {
  readCorrectionHistory,
  reviewCorrectionConsultation,
} from '@/lib/agent/memory-slots/correction-consultations'
import { AppError } from '@/lib/errors'
import { validTimeZone } from '@/mexerica/berga/brief-policy'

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
    captureEnabled: z.boolean().optional(),
    dreamingEnabled: z.boolean().optional(),
    dreamingTimeZone: z.string().min(1).max(64).refine(validTimeZone).optional(),
    memoryModel: z
      .union([memoryModelSelection, ownSelection, z.literal('auto')])
      .nullable()
      .optional(),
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
const batch = z
  .object({
    items: z
      .array(z.object({ id: z.string().min(1).max(200), revision }).strict())
      .min(1)
      .max(50)
      .refine((items) => new Set(items.map(({ id }) => id.toLowerCase())).size === items.length),
    action: z.enum(['verify', 'validity', 'remove']),
    validUntil: z.string().datetime().nullable().optional(),
  })
  .strict()
  .refine((value) => (value.action === 'validity') === (value.validUntil !== undefined))
const decision = z.object({ revision, action: z.enum(['accept', 'dismiss']) }).strict()
const consultation = z.object({ revision, sessionId: z.string().min(1).max(200) }).strict()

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

agent.get('/memory-settings', async (c) => {
  const account = await owner(c)
  const [saved, counts, memoryModels, connections] = await Promise.all([
    preferences(account),
    checks(account),
    memoryModelOptions(account.userId),
    memoryConnections(account),
  ])

  return c.json({
    ...saved,
    memoryModels,
    memoryConnections: connections,
    semantic: { status: semanticStatus() },
    shelfLife: shelfLife(),
    checks: counts,
  })
})
agent.put('/memory-settings', async (c) => {
  const account = await owner(c)
  const choice = await body(c, patch)

  if (choice.memoryModel && choice.memoryModel !== 'auto') {
    const picked = choice.memoryModel
    const offered =
      'runtimeId' in picked
        ? (await memoryConnections(account)).some(
            ({ runtimeId, models }) =>
              runtimeId === picked.runtimeId && models.includes(picked.model),
          )
        : (await memoryModelOptions(account.userId)).some(
            ({ id, efforts }) => id === picked.routeId && efforts.includes(picked.effort),
          )

    if (!offered) throw new AppError(400, 'invalid_request', 'Memory model is unavailable')
  }

  return c.json(await updatePreferences(account, choice))
})
agent.get('/memories/:memoryId/history', async (c) => {
  c.header('Cache-Control', 'no-store')

  return c.json(await readCorrectionHistory(await viewer(c)))
})
agent.post('/memories/:memoryId/history/review', async (c) => {
  const target = await viewer(c)
  const { revision: correctedRevision, sessionId } = await body(c, consultation)

  await reviewCorrectionConsultation(target, correctedRevision, sessionId)

  return c.json({ ok: true })
})
// Personal memories only: a team memory is a shared decision, one at a time.
agent.post('/memories/batch', async (c) => {
  const account = await owner(c)

  if (c.req.query('scope') !== 'personal')
    throw new AppError(400, 'invalid_request', 'Select your personal memories')

  return c.json({ ok: true, ...(await controls().manageMany(account, await body(c, batch))) })
})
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
