// Which message started the conversation's newest turn from a person signed in to the app, kept
// in a collection of Mexerica's own (MEP-194). A chat sent by an agent's run, a CLI or agent
// token or a runtime records nothing, so device apps never answer it. The turn that request starts
// is tied to the mark once, from inside that same request, and nothing else can claim it.
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'

import { createMiddleware } from 'hono/factory'

import { config } from '@/config'
import { db } from '@/lib/db'

import { agentCalendarEnabled } from '../google-calendar/agent-auth'
import { googleCalendarAvailable } from '../google-calendar/availability'
import { feedsAvailable } from '../google-calendar/feeds/feeds'

import { humanTurnToken } from './runtime-caller'

import type { AuthVariables } from '@/middleware/auth'

/** Device apps, calendars and Gmail recipient checks rely on the person's own typed message. */
export const humanTurnsNeeded = () =>
  config.mexericaDeviceApps.enabled ||
  (config.mexericaGmailReview.enabled && config.mexericaOutsideCheck.enabled) ||
  agentCalendarEnabled() ||
  googleCalendarAvailable() ||
  feedsAvailable()

type HumanTurnDoc = {
  _id: string
  sessionId: string
  userId: string
  messageId: string
  /** The app request that sent the message; only a turn it starts may be tied to it. */
  nonce: string
  /** The turn that answers this message and the id of the runtime token minted for it. */
  turnKey?: string
  jti?: string
  at: Date
}

export type HumanTurn = { messageId: string; turnKey?: string; jti?: string }

/** The person's message an app request carries, while that request runs. */
export type HumanRequest = { sessionId: string; userId: string; messageId: string; nonce: string }

const requests = new AsyncLocalStorage<HumanRequest>()

// One mark per person in a conversation: someone else posting to it never moves the owner's mark.
const turnId = (sessionId: string, userId: string) => `${userId}/${sessionId}`

export type HumanTurnStore = {
  record: (sessionId: string, userId: string, messageId: string, nonce: string) => Promise<void>
  /** Ties the marked message, once, to the turn that answers it and that turn's runtime token. */
  bind: (mark: HumanRequest, turnKey: string, jti: string) => Promise<void>
  turn: (sessionId: string, userId: string) => Promise<HumanTurn | null>
}

const turns = () => db().collection<HumanTurnDoc>('mexerica_device_app_human_turns')

let indexed: Promise<unknown> | null = null

export function mongoHumanTurnStore(): HumanTurnStore {
  return {
    record: async (sessionId, userId, messageId, nonce) => {
      indexed ??= turns()
        .createIndex({ at: 1 }, { expireAfterSeconds: 24 * 60 * 60 })
        .catch(() => {
          indexed = null
        })
      await turns().updateOne(
        { _id: turnId(sessionId, userId) },
        {
          $set: { sessionId, userId, messageId, nonce, at: new Date() },
          $unset: { turnKey: '', jti: '' },
        },
        { upsert: true },
      )
    },
    bind: async ({ sessionId, userId, messageId, nonce }, turnKey, jti) => {
      await turns().updateOne(
        {
          _id: turnId(sessionId, userId),
          sessionId,
          userId,
          messageId,
          nonce,
          turnKey: { $exists: false },
        },
        { $set: { turnKey, jti } },
      )
    },
    turn: async (sessionId, userId) => {
      const doc = await turns().findOne(
        { _id: turnId(sessionId, userId), sessionId, userId },
        { projection: { messageId: 1, turnKey: 1, jti: 1 } },
      )

      return doc ? { messageId: doc.messageId, turnKey: doc.turnKey, jti: doc.jti } : null
    },
  }
}

type ChatBody = { id?: unknown; resume?: unknown; messages?: unknown }

/** The id of the newest person message a chat request carries, or null. */
export function sentMessageId(body: unknown): { sessionId: string; messageId: string } | null {
  const chat = (body ?? {}) as ChatBody

  if (typeof chat.id !== 'string' || chat.resume === true || !Array.isArray(chat.messages))
    return null
  const last = chat.messages.at(-1) as { id?: unknown; role?: unknown } | undefined

  return last?.role === 'user' && typeof last.id === 'string'
    ? { sessionId: chat.id, messageId: last.id }
    : null
}

/** Runs ahead of the Nuphos chat route; records only a person's own session, never fails it. */
export function humanTurnRecorder(
  enabled: () => boolean = humanTurnsNeeded,
  store: () => HumanTurnStore = mongoHumanTurnStore,
) {
  return createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    const human =
      c.req.method === 'POST' &&
      enabled() &&
      Boolean(c.get('sessionId')) &&
      !c.get('cliToken') &&
      !c.get('agentRun') &&
      !c.get('previewConversationOwnerUserId')
    const sent = human ? sentMessageId(await c.req.json().catch(() => null)) : null

    const mark = sent ? { ...sent, userId: c.get('userId'), nonce: randomUUID() } : null
    const recorded = mark
      ? await store()
          .record(mark.sessionId, mark.userId, mark.messageId, mark.nonce)
          .then(() => true)
          .catch(() => false)
      : false

    if (!mark || !recorded) return next()
    await requests.run(mark, next)
  })
}

type TurnMessage = { id?: string; role?: string }
type McpServer = { name: string; headers?: { name: string; value: string }[] }

/**
 * Called when a turn the person sent gets its runtime credentials: ties their marked message to
 * this turn and to the token the runtime will call the bot's tools with. Never fails the turn.
 */
export async function bindHumanTurn(
  turn: {
    sessionId: string
    userId: string
    actorUserId?: string
    humanTurn?: boolean
    messages: TurnMessage[]
  },
  turnKey: string | undefined,
  mcpServers: McpServer[],
  enabled: () => boolean = humanTurnsNeeded,
  store: () => HumanTurnStore = mongoHumanTurnStore,
): Promise<void> {
  const mark = requests.getStore()

  if (!enabled() || !turn.humanTurn || !turnKey || !mark) return
  const actor = turn.actorUserId ?? turn.userId
  const last = turn.messages.at(-1)
  const authorization = mcpServers
    .find((server) => server.name === 'nuphos-tools')
    ?.headers?.find((header) => header.name === 'Authorization')?.value
  const claims = humanTurnToken(authorization)

  if (last?.role !== 'user' || last.id !== mark.messageId) return
  if (mark.sessionId !== turn.sessionId || mark.userId !== actor) return
  if (claims?.sub !== actor || claims.sid !== turn.sessionId) return
  await store()
    .bind(mark, turnKey, claims.jti)
    .catch(() => undefined)
}
