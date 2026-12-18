// The answer wired to this server: config, Mongo, the conversation the save landed in and X itself.
import { config } from '@/config'
import { getReadableConversation } from '@/lib/agent/db/conversations'
import { agentMessages } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'

import { sessionSealKeys } from '../whatsapp/session-crypto'
import { botAccess } from './bot-access'
import { liveGate } from './acks'
import { mongoBotTokenStore } from './token-store'
import { xClient } from './x-api'

import type { AckDeps, AckRow, AckStore } from './acks'
import type { ConnectDeps } from './connect'

export const CALLBACK_PATH = '/mexerica/x-bot/oauth/callback'

const settings = () => config.mexericaXBot

export const tokenKeys = () =>
  sessionSealKeys(
    settings().tokenKey,
    settings().tokenKeyPrevious,
    'MEXERICA_X_BOT_TOKEN_KEY',
    'xbot',
  )

/** The X app and the token key are configured; the bot may still need its one-time connection. */
export const xBotConfigured = () =>
  Boolean(
    settings().enabled && settings().clientId && settings().clientSecret && settings().tokenKey,
  )

export const redirectUri = () =>
  settings().redirectUri ?? `${config.auth.publicBaseUrl}${CALLBACK_PATH}`

const client = () =>
  xClient({ clientId: settings().clientId!, clientSecret: settings().clientSecret! })

export function connectDeps(): ConnectDeps {
  return {
    store: mongoBotTokenStore(),
    client: client(),
    keys: tokenKeys,
    clientId: settings().clientId!,
    redirectUri: redirectUri(),
    username: settings().username,
  }
}

export const ackRows = () => db().collection<AckRow>('mexerica_x_bot_acks')

let indexed: Promise<unknown> | null = null

function ready() {
  indexed ??= Promise.all([
    ackRows().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ackRows().createIndex({ userId: 1, createdAt: -1 }),
    ackRows().createIndex({ createdAt: -1 }),
    ackRows().createIndex(
      { mentionId: 1 },
      { unique: true, partialFilterExpression: { mentionId: { $type: 'string' } } },
    ),
  ]).catch(() => {
    indexed = null
  })

  return indexed
}

const duplicate = (error: unknown) => (error as { code?: unknown }).code === 11000

export function mongoAckStore(): AckStore {
  return {
    async countSince(since, userId) {
      await ready()

      return ackRows().countDocuments({ createdAt: { $gte: since }, ...(userId ? { userId } : {}) })
    },
    async insert(row) {
      await ready()
      try {
        await ackRows().insertOne(row)

        return true
      } catch (error) {
        if (duplicate(error)) return false
        throw error
      }
    },
    async claimMention(id, mentionId) {
      try {
        const claimed = await ackRows().updateOne(
          { _id: id, mentionId: { $exists: false } },
          { $set: { mentionId } },
        )

        return claimed.modifiedCount === 1
      } catch (error) {
        if (duplicate(error)) return false
        throw error
      }
    },
    async finish(id, status, extra) {
      await ackRows().updateOne({ _id: id }, { $set: { ...extra, status } })
    },
  }
}

/** The save reached the server: a recent message the person sent in that conversation holds the post. */
export async function savedInConversation(row: AckRow): Promise<boolean> {
  const conversation = await getReadableConversation(row.sessionId, row.userId, row.teamId)

  if (!conversation) return false
  const recent = await agentMessages()
    .find({ sessionId: row.sessionId, userId: conversation.userId, role: 'user' })
    .sort({ index: -1 })
    .limit(5)
    .toArray()
  const marker = `/status/${row.postId}`

  const sentBy = (message: (typeof recent)[number]) => message.metadata?.sender.id ?? message.userId

  return recent.some(
    (message) => sentBy(message) === row.userId && JSON.stringify(message.parts).includes(marker),
  )
}

export function liveAckDeps(): AckDeps {
  const store = mongoBotTokenStore()
  const x = client()

  return {
    enabled: xBotConfigured,
    limits: settings(),
    like: settings().like,
    store: mongoAckStore(),
    gate: liveGate,
    access: () => botAccess({ store, client: x, keys: tokenKeys }),
    expireAccess: (version) => store.expireAccess(version),
    x,
    saved: savedInConversation,
    schedule: (run, ms) => {
      const timer = setTimeout(run, ms)

      timer.unref?.()
    },
  }
}
