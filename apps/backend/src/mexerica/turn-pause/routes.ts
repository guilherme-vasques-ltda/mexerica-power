// MEP-1574: the routes behind a paused turn's card. The server announces what it can do on
// /agent/mexerica-turn-pause/capabilities; an app that does not find them keeps the plain warning.
import { Hono } from 'hono'
import { z } from 'zod'

import { getReadableConversation } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { AppError } from '@/lib/errors'

import { cancelPause, continuePause, reassignPause } from './actions'
import { pausesOfChat } from './chat'
import { currentPause } from './recovery'
import { decidedStatus, findTurnPause } from './store'

import type { PauseActionDeps, PauseOutcome } from './actions'
import type { TurnPause } from './store'
import type { Context, Env } from 'hono'

/** What this server says about paused turns; each key present only when on. */
export const turnPauseCapabilities = (enabled: boolean) =>
  enabled
    ? { turnPause: { version: 1, continue: true, cancel: true, reassign: true, chats: true } }
    : {}

const reassignBody = z.object({ targetSessionId: z.string().min(1).max(128) })

/** What the app wires in: the flag, the actions, and who is asking in which team. */
export type TurnPauseRouteDeps<E extends Env> = {
  enabled: () => boolean
  actions: PauseActionDeps
  identify: (
    c: Context<E>,
  ) => Promise<{ userId: string; teamId: string | undefined; human: boolean }>
}

/** A person who may send in the conversation, as for its Stop. */
async function actingScope<E extends Env>(c: Context<E>, deps: TurnPauseRouteDeps<E>) {
  const { userId, teamId, human } = await deps.identify(c)
  const conversation = await getReadableConversation(c.req.param('sessionId') ?? '', userId, teamId)

  if (!conversation) throw new AppError(404, 'not_found', 'Conversation not found')
  if (!(await canReplyIn(conversation, userId)))
    throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')

  return { userId, conversation, human }
}

/** What any card says of a pause. */
const shown = (pause: TurnPause) => ({
  id: pause._id,
  status: pause.status,
  code: pause.code,
  count: pause.count,
  pausedAt: pause.pausedAt.toISOString(),
  expiresAt: pause.expiresAt.toISOString(),
})

function answer(c: Context, outcome: PauseOutcome | { kind: 'not_allowed' }) {
  if (outcome.kind === 'done' || outcome.kind === 'already')
    return c.json({
      ok: true,
      status: decidedStatus(outcome.pause.status),
      already: outcome.kind === 'already',
    })
  if (outcome.kind === 'conflict')
    return c.json(
      {
        error: {
          code: 'turn_pause_settled',
          message: 'This pause was already handled.',
          status: decidedStatus(outcome.pause.status),
        },
      },
      409,
    )
  if (outcome.kind === 'expired')
    throw new AppError(410, 'turn_pause_expired', 'This pause expired and was let go.')
  if (outcome.kind === 'not_allowed')
    throw new AppError(403, 'turn_pause_reassign_refused', 'That Bot cannot take this job.')
  throw new AppError(404, 'not_found', 'This pause no longer exists')
}

export function createTurnPauseRoutes<E extends Env>(deps: TurnPauseRouteDeps<E>) {
  const { enabled, actions } = deps
  const app = new Hono<E>()

  app.get('/mexerica-turn-pause/capabilities', (c) => {
    c.header('Cache-Control', 'no-store')

    return c.json(turnPauseCapabilities(enabled()))
  })

  // What a reload shows again: derived from the database, never from the stream.
  app.get('/conversations/:sessionId/mexerica-turn-pause', async (c) => {
    const { userId, conversation } = await actingScope(c, deps)
    const pause = enabled() ? await currentPause(conversation.sessionId) : null

    c.header('Cache-Control', 'no-store')
    if (pause?.status !== 'paused') return c.json({ pause: null })

    return c.json({
      pause: {
        ...shown(pause),
        tool: pause.tool,
        steps: pause.summary.steps,
        failed: pause.summary.failed,
        candidates: (await actions.candidates(pause, userId)).slice(0, 20),
      },
    })
  })

  // The cards of a Bot's own chat or a group (MEP-1787): one per Bot whose turn there is paused.
  // Everyone in the chat sees that it stopped; only who may decide gets the tool and the choices.
  app.get('/conversations/:sessionId/mexerica-turn-pauses', async (c) => {
    const { userId, teamId, human } = await deps.identify(c)
    const chat = await getReadableConversation(c.req.param('sessionId'), userId, teamId)

    if (!chat) throw new AppError(404, 'not_found', 'Conversation not found')
    c.header('Cache-Control', 'no-store')
    if (!enabled() || !chat.teamId || chat.kind !== 'channel') return c.json({ pauses: [] })
    const { here, away } = await pausesOfChat(chat, { userId, teamId: chat.teamId, human })

    return c.json({
      pauses: await Promise.all(
        here.map(async ({ pause, botName, canDecide }) => ({
          ...shown(pause),
          sessionId: pause.sessionId,
          botName,
          canDecide,
          tool: canDecide ? pause.tool : null,
          candidates: canDecide ? (await actions.candidates(pause, userId)).slice(0, 20) : [],
        })),
      ),
      away,
    })
  })

  const scoped = async (c: Context<E>) => {
    // Off, a pause left from before holds nothing back, so there is nothing to decide.
    if (!enabled()) throw new AppError(404, 'not_found', 'This pause no longer exists')
    const scope = await actingScope(c, deps)
    const pause = await findTurnPause(c.req.param('pauseId') ?? '')

    // A decision is a person's: an agent's, a run's or a token's credential cannot make it.
    if (!scope.human)
      throw new AppError(
        403,
        'human_credential_required',
        'Only a signed-in person can decide this',
      )
    if (!pause || pause.sessionId !== scope.conversation.sessionId)
      throw new AppError(404, 'not_found', 'This pause no longer exists')

    return scope
  }

  app.post('/conversations/:sessionId/mexerica-turn-pause/:pauseId/continue', async (c) => {
    const { userId, conversation } = await scoped(c)

    return answer(c, await continuePause(conversation, c.req.param('pauseId'), userId, actions))
  })

  app.post('/conversations/:sessionId/mexerica-turn-pause/:pauseId/cancel', async (c) => {
    const { userId, conversation } = await scoped(c)

    return answer(c, await cancelPause(conversation, c.req.param('pauseId'), userId, actions))
  })

  app.post('/conversations/:sessionId/mexerica-turn-pause/:pauseId/reassign', async (c) => {
    const { userId, conversation } = await scoped(c)
    const body = reassignBody.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid request')

    return answer(
      c,
      await reassignPause(
        conversation,
        c.req.param('pauseId'),
        body.data.targetSessionId,
        userId,
        actions,
      ),
    )
  })

  return app
}
