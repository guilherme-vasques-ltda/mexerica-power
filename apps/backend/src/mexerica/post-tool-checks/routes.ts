import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { getReadableConversation } from '@/lib/agent/db/conversations'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { POST_TOOL_RULE_CATALOG } from './catalog'
import { evaluatePostToolEvent } from './evaluator'
import { defaultPostToolConfig, postToolConfigSchema, postToolEventSchema } from './policy'
import { deletePostToolConfig, readPostToolConfig, writePostToolConfig } from './store'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { Context } from 'hono'

type Env = {
  Variables: {
    userId: string
    teamId: string
    sessionId?: string
    agentRun?: unknown
    cliToken?: unknown
    previewConversationOwnerUserId?: string
  }
}

type ReadableSession = Pick<
  AgentConversation,
  'sessionId' | 'userId' | 'teamId' | 'external' | 'archivedAt'
>

export type PostToolCheckRouteDeps = {
  readConversation: (
    sessionId: string,
    userId: string,
    teamId: string,
  ) => Promise<ReadableSession | null>
  readConfig: typeof readPostToolConfig
  writeConfig: typeof writePostToolConfig
  deleteConfig: typeof deletePostToolConfig
}

const sessionParam = zv(
  'param',
  z.object({ sessionId: z.string().regex(/^[\w:-][\w.:-]{0,127}$/u) }),
)

async function requireSession(
  c: Context<Env>,
  sessionId: string,
  deps: PostToolCheckRouteDeps,
  ownerOnly = false,
) {
  const userId = c.get('userId')
  const teamId = c.get('teamId')
  const session = await deps.readConversation(sessionId, userId, teamId)

  if (
    session?.teamId !== teamId ||
    session.external ||
    session.archivedAt ||
    (ownerOnly && session.userId !== userId)
  ) {
    throw new AppError(404, 'not_found', 'Session not found')
  }

  return { teamId, userId: session.userId, sessionId }
}

/** Mounted under /teams/:teamId/mexerica-post-tool-checks after team membership checks. */
export function createPostToolCheckRoutes(
  deps: PostToolCheckRouteDeps = {
    readConversation: getReadableConversation,
    readConfig: readPostToolConfig,
    writeConfig: writePostToolConfig,
    deleteConfig: deletePostToolConfig,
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
      throw new AppError(403, 'session_required', 'Sign in to the app to manage post-tool checks.')
    }
    await next()
  })
  app.use('*', bodyLimit({ maxSize: 512_000 }))

  app.get('/catalog', (c) =>
    c.json({
      version: 1,
      rules: POST_TOOL_RULE_CATALOG,
      defaults: defaultPostToolConfig(),
    }),
  )

  app.get('/:sessionId', sessionParam, async (c) => {
    const scope = await requireSession(c, c.req.valid('param').sessionId, deps)
    const config = await deps.readConfig(scope)

    return c.json({ version: 1, sessionId: scope.sessionId, config })
  })

  app.put('/:sessionId', sessionParam, zv('json', postToolConfigSchema), async (c) => {
    const scope = await requireSession(c, c.req.valid('param').sessionId, deps, true)
    const saved = await deps.writeConfig(scope, c.req.valid('json'))

    return c.json({
      version: 1,
      sessionId: scope.sessionId,
      config: saved.config,
      updatedAt: saved.updatedAt.toISOString(),
    })
  })

  app.delete('/:sessionId', sessionParam, async (c) => {
    const scope = await requireSession(c, c.req.valid('param').sessionId, deps, true)
    const deleted = await deps.deleteConfig(scope)

    return c.json({
      version: 1,
      sessionId: scope.sessionId,
      deleted,
      config: defaultPostToolConfig(),
    })
  })

  app.post('/:sessionId/evaluate', sessionParam, zv('json', postToolEventSchema), async (c) => {
    const scope = await requireSession(c, c.req.valid('param').sessionId, deps)
    const config = await deps.readConfig(scope)
    const result = evaluatePostToolEvent(c.req.valid('json'), config)

    return c.json({
      version: 1,
      sessionId: scope.sessionId,
      config,
      ...result,
    })
  })

  return app
}
