import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { DIRECT_SEARCH_MAX_COST_MICROS } from '@/config/mexerica-websearch'
import { postChannelMessage } from '@/lib/agent/channel-chat'
import { startConversationTurn } from '@/lib/agent/conversation-turn'
import { AppError } from '@/lib/errors'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { systemSender } from '@/lib/agent/message-metadata'
import { logError } from '@/lib/observability'
import { TurnRequeueDeferredError } from '@/mexerica/bot-dispatch/deferred-requeue'
import { publicSearchNoticeId } from '@/mexerica/engine/public-search-notice'
import { publicSearchUnavailable, searchQuery } from '@/mexerica/engine/public-search-policy'
import {
  confirmPublicSearch,
  previewPublicSearch,
  publicSearchAvailable,
} from '@/mexerica/engine/public-search-preview'

import {
  assertConversationSendable,
  readTeamIdCandidate,
  resolveVerifiedTeamId,
} from './team-scope'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

const base = '/conversations/:sessionId/public-search'
const draft = z
  .object({
    v: z.literal(1),
    query: z.string().refine(searchQuery),
    maxCostMicros: z.number().int().positive().max(DIRECT_SEARCH_MAX_COST_MICROS),
  })
  .strict()
const acceptance = draft.extend({ offerId: z.string().uuid() }).strict()

async function signedInScope(c: Context<{ Variables: AuthVariables }>) {
  const userId = c.get('userId')
  const signInId = c.get('sessionId')

  if (!signInId || c.get('cliToken') || c.get('agentRun')) throw publicSearchUnavailable()
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const sessionId = c.req.param('sessionId')

  if (!teamId || !sessionId) throw publicSearchUnavailable()
  const channel = await assertConversationSendable(sessionId, userId, teamId)

  if (!channel) throw publicSearchUnavailable()

  return { channel, userId, teamId, signInId }
}

export const publicSearchRoutes = new Hono<{ Variables: AuthVariables }>()

publicSearchRoutes.get(base, async (c) => {
  c.header('Cache-Control', 'private, no-store')
  try {
    const { channel, ...scope } = await signedInScope(c)

    return c.json({ v: 1, available: await publicSearchAvailable(channel, scope) })
  } catch (error) {
    if (!(error instanceof AppError) || error.status >= 500) throw error

    return c.json({ v: 1, available: false })
  }
})

publicSearchRoutes.use(`${base}/*`, bodyLimit({ maxSize: 4096 }))
publicSearchRoutes.post(`${base}/preview`, async (c) => {
  c.header('Cache-Control', 'private, no-store')
  const parsed = draft.safeParse(await c.req.json().catch(() => null))

  if (!parsed.success) throw publicSearchUnavailable()
  const { channel, ...scope } = await signedInScope(c)

  return c.json(await previewPublicSearch(channel, { ...scope, ...parsed.data }))
})

publicSearchRoutes.post(`${base}/confirm`, async (c) => {
  c.header('Cache-Control', 'private, no-store')
  const parsed = acceptance.safeParse(await c.req.json().catch(() => null))

  if (!parsed.success) throw publicSearchUnavailable()
  const { channel, ...scope } = await signedInScope(c)
  const { offerId, query } = parsed.data
  const { bot, consent } = await confirmPublicSearch(channel, { ...scope, ...parsed.data })
  const author = await createMessageMetadata(scope.userId, 'nuphos')

  try {
    const { run, status } = await startConversationTurn(
      {
        userId: scope.userId,
        teamId: scope.teamId,
        targetSessionId: bot.sessionId,
        messageId: offerId,
        locale: bot.metadata?.locale ?? 'en-US',
        speaksIn: channel.sessionId,
        deferRequeue: true,
        beforeRun: async () => {
          if (consent.expiresAt <= Date.now()) throw publicSearchUnavailable()
          const stored = await postChannelMessage(channel, {
            id: offerId,
            text: query,
            metadata: author,
            signedIn: true,
            publicSearch: consent,
          })

          if (!stored) throw publicSearchUnavailable()
        },
      },
      bot,
      query,
      'agent.resource',
      systemSender(publicSearchNoticeId(channel.sessionId, offerId), 'Anthropic'),
    )

    if (status !== 'started') throw publicSearchUnavailable()
    void run.catch((error: unknown) => logError('agent.public_search.turn_failed', error, {}))
  } catch (error) {
    if (error instanceof TurnRequeueDeferredError) throw publicSearchUnavailable()
    throw error
  }

  return c.json({ v: 1, requestId: offerId, status: 'accepted', actualCostMicros: null }, 202)
})
