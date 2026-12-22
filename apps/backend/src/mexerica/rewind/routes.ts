import { Hono } from 'hono'
import { z } from 'zod'

import { mexericaRewindEnabled } from '@/config/mexerica-rewind'
import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'

import { assertRewindable } from './rules'
import { rewindConversation, undoRewind } from './service'
import { serializeRewind } from './view'

import type { Context } from 'hono'

type RewindEnv = { Variables: { userId: string } }
/** What the agent router knows of a request. */
type Caller<E extends RewindEnv> = {
  /** The team it acts in, verified by the router's team scope. */
  resolveTeam: (c: Context<E>, bodyTeamId?: string) => Promise<string | undefined>
  /** Whether an agent sent it, rather than a person. */
  isAgent: (c: Context<E>) => boolean
}

const id = z.string().min(1).max(200)
const rewindBody = z.object({ messageId: id, teamId: z.string().optional() })
const undoBody = z.object({ rewindId: id, teamId: z.string().optional() })

/** The conversation, for its owner in person: like moving it, no one else and no agent. */
async function ownConversation<E extends RewindEnv>(
  c: Context<E>,
  { resolveTeam, isAgent }: Caller<E>,
  teamId?: string,
) {
  if (!mexericaRewindEnabled()) throw new AppError(404, 'not_found', 'Not found')
  const userId = c.get('userId')
  const conversation = await getReadableConversation(
    c.req.param('sessionId') ?? '',
    userId,
    await resolveTeam(c, teamId),
  )

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
  if (conversation.userId !== userId || isAgent(c))
    throw new AppError(403, 'conversation_read_only', 'Only the conversation owner can rewind it')
  assertRewindable(
    conversation,
    (await getSlackAgentThreadBySessionId(conversation.sessionId)) !== null,
  )

  return conversation
}

const body = async <T>(c: Context, schema: z.ZodType<T>): Promise<T> => {
  const parsed = schema.safeParse(await c.req.json().catch(() => null))

  if (!parsed.success) throw new AppError(400, 'invalid_request', 'Invalid request body')

  return parsed.data
}

export function createRewindRoutes<E extends RewindEnv>(caller: Caller<E>) {
  const routes = new Hono<E>()

  routes.post('/conversations/:sessionId/rewind', async (c) => {
    const { messageId, teamId } = await body(c, rewindBody)
    const conversation = await ownConversation(c, caller, teamId)

    return c.json({
      rewind: serializeRewind(await rewindConversation(conversation, messageId)) ?? null,
    })
  })

  routes.post('/conversations/:sessionId/rewind/undo', async (c) => {
    const { rewindId, teamId } = await body(c, undoBody)
    const conversation = await ownConversation(c, caller, teamId)

    return c.json({ rewind: serializeRewind(await undoRewind(conversation, rewindId)) ?? null })
  })

  return routes
}
