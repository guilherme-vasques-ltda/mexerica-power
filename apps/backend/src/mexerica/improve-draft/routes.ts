// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { getReadableConversation } from '@/lib/agent/db/conversations'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import {
  createImproveDraft,
  createImproveDraftSchema,
  decideImproveDraft,
  decideImproveDraftSchema,
  draftIdSchema,
  improveDraftView,
  sessionIdSchema,
} from './draft'
import { validateImproveDraftSecurity } from './security'
import { mongoImproveDraftStore } from './store'

import type { ImproveSecurityOutcome } from './draft'
import type { ImproveDraftStore } from './store'
import type { AgentConversation } from '@/lib/agent/db/shared'

type Env = {
  Variables: {
    teamId: string
    userId: string
    sessionId?: string
    agentRun?: boolean
    cliToken?: unknown
    previewConversationOwnerUserId?: string
  }
}

type ReadableSource = Pick<AgentConversation, 'sessionId' | 'teamId' | 'external' | 'archivedAt'>

type Dependencies = {
  readConversation: (
    sessionId: string,
    userId: string,
    teamId: string,
  ) => Promise<ReadableSource | null>
  store: ImproveDraftStore
  validateSecurity: (
    input: Pick<z.infer<typeof createImproveDraftSchema>, 'target' | 'proposedText'>,
  ) => Promise<ImproveSecurityOutcome>
  now: () => Date
}

const listQuerySchema = z.object({
  sourceSessionId: sessionIdSchema.optional(),
})
const idParamSchema = z.object({ id: draftIdSchema })

async function assertReadableSource(
  deps: Dependencies,
  sourceSessionId: string,
  userId: string,
  teamId: string,
) {
  const source = await deps.readConversation(sourceSessionId, userId, teamId)

  if (source?.teamId !== teamId || source.external || source.archivedAt) {
    throw new AppError(404, 'not_found', 'Conversation not found')
  }
}

/** Mounted under `/teams/:teamId/mexerica-improve-drafts` after team membership check. */
export function createImproveDraftRoutes(
  deps: Dependencies = {
    readConversation: getReadableConversation,
    store: mongoImproveDraftStore,
    validateSecurity: validateImproveDraftSecurity,
    now: () => new Date(),
  },
) {
  const app = new Hono<Env>()

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (
      !c.get('sessionId') ||
      c.get('agentRun') ||
      c.get('cliToken') ||
      c.get('previewConversationOwnerUserId')
    ) {
      throw new AppError(
        403,
        'session_required',
        'Sign in to the app to manage improvement drafts.',
      )
    }
    await next()
  })
  app.use('*', bodyLimit({ maxSize: 100_000 }))

  app.get('/', zv('query', listQuerySchema), async (c) => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const { sourceSessionId } = c.req.valid('query')

    if (sourceSessionId) await assertReadableSource(deps, sourceSessionId, userId, teamId)
    const docs = await deps.store.list(teamId, userId, sourceSessionId)

    return c.json({ version: 1, drafts: docs.map(improveDraftView) })
  })

  app.get('/:id', zv('param', idParamSchema), async (c) => {
    const doc = await deps.store.get(c.get('teamId'), c.get('userId'), c.req.valid('param').id)

    if (!doc) throw new AppError(404, 'not_found', 'Improvement draft not found')

    return c.json({ version: 1, draft: improveDraftView(doc) })
  })

  app.post('/', zv('json', createImproveDraftSchema), async (c) => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const input = c.req.valid('json')

    await assertReadableSource(deps, input.sourceSessionId, userId, teamId)
    const security = await deps.validateSecurity(input)
    const doc = createImproveDraft({ teamId, userId }, input, security, deps.now())

    await deps.store.insert(doc)

    return c.json({ version: 1, draft: improveDraftView(doc) }, 201)
  })

  app.post(
    '/:id/decide',
    zv('param', idParamSchema),
    zv('json', decideImproveDraftSchema),
    async (c) => {
      const teamId = c.get('teamId')
      const userId = c.get('userId')
      const { id } = c.req.valid('param')
      const doc = await deps.store.get(teamId, userId, id)

      if (!doc) throw new AppError(404, 'not_found', 'Improvement draft not found')
      const next = decideImproveDraft(doc, c.req.valid('json'), deps.now())
      const saved = await deps.store.commitDecision(teamId, userId, id, doc.revision, next)

      if (!saved) {
        throw new AppError(409, 'draft_changed', 'Review the latest draft before continuing.')
      }

      return c.json({ version: 1, draft: improveDraftView(saved) })
    },
  )

  return app
}
