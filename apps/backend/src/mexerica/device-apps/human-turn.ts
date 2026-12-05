// Which message started the conversation's newest turn from a person signed in to the app, kept
// in a collection of Mexerica's own (MEP-194). A chat sent by an agent's run, a CLI or agent
// token or a runtime records nothing, so device apps never answer it.
import { createMiddleware } from 'hono/factory'

import { config } from '@/config'
import { db } from '@/lib/db'

import type { AuthVariables } from '@/middleware/auth'

type HumanTurnDoc = { _id: string; sessionId: string; userId: string; messageId: string; at: Date }

// One mark per person in a conversation: someone else posting to it never moves the owner's mark.
const turnId = (sessionId: string, userId: string) => `${userId}/${sessionId}`

export type HumanTurnStore = {
  record: (sessionId: string, userId: string, messageId: string) => Promise<void>
  messageId: (sessionId: string, userId: string) => Promise<string | null>
}

const turns = () => db().collection<HumanTurnDoc>('mexerica_device_app_human_turns')

let indexed: Promise<unknown> | null = null

export function mongoHumanTurnStore(): HumanTurnStore {
  return {
    record: async (sessionId, userId, messageId) => {
      indexed ??= turns()
        .createIndex({ at: 1 }, { expireAfterSeconds: 24 * 60 * 60 })
        .catch(() => {
          indexed = null
        })
      await turns().updateOne(
        { _id: turnId(sessionId, userId) },
        { $set: { sessionId, userId, messageId, at: new Date() } },
        { upsert: true },
      )
    },
    messageId: async (sessionId, userId) =>
      (
        await turns().findOne(
          { _id: turnId(sessionId, userId), sessionId, userId },
          { projection: { messageId: 1 } },
        )
      )?.messageId ?? null,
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
  enabled: () => boolean = () => config.mexericaDeviceApps.enabled,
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

    if (sent)
      await store()
        .record(sent.sessionId, c.get('userId'), sent.messageId)
        .catch(() => {})
    await next()
  })
}
