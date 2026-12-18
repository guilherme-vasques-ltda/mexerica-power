// The answer wired to this server: config, Mongo, the conversation the save landed in and X itself.
import { config } from '@/config'
import { getReadableConversation } from '@/lib/agent/db/conversations'
import { agentMessages } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'

import { sessionSealKeys } from '../whatsapp/session-crypto'
import { liveGate } from './acks'
import { botAccess } from './bot-access'
import { mongoXLinkStore } from './links'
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
    links: mongoXLinkStore(),
    client: client(),
    keys: tokenKeys,
    clientId: settings().clientId!,
    redirectUri: redirectUri(),
    username: settings().username,
    ...(settings().userId ? { botUserId: settings().userId } : {}),
    like: settings().like,
  }
}

export const ackRows = () => db().collection<AckRow>('mexerica_x_bot_acks')

let indexed: Promise<unknown> | null = null

function ready() {
  indexed ??= Promise.all([
    ackRows().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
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

const quota = () =>
  db().collection<{ _id: string; count: number; expiresAt: Date }>('mexerica_x_bot_quota')

let quotaIndexed: Promise<unknown> | null = null

function quotaReady() {
  quotaIndexed ??= quota()
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch(() => {
      quotaIndexed = null
    })

  return quotaIndexed
}

/** One unit from a bucket, atomically; false once it is spent. */
async function take(id: string, limit: number, expiresAt: Date): Promise<boolean> {
  try {
    const taken = await quota().findOneAndUpdate(
      { _id: id, count: { $lt: limit } },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
      { upsert: true, returnDocument: 'after' },
    )

    return taken !== null
  } catch (error) {
    // The bucket exists and is full: the upsert collided with it.
    if (duplicate(error)) return false
    throw error
  }
}

async function giveBack(ids: string[]) {
  if (ids.length)
    await quota().updateMany({ _id: { $in: ids }, count: { $gt: 0 } }, { $inc: { count: -1 } })
}

export function mongoAckStore(): AckStore {
  return {
    async reserve(buckets) {
      await quotaReady()
      const taken: string[] = []

      for (const bucket of buckets) {
        if (!(await take(bucket.id, bucket.limit, bucket.expiresAt))) {
          await giveBack(taken)

          return false
        }
        taken.push(bucket.id)
      }

      return true
    },
    release: giveBack,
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

const SAVE_WINDOW_MS = 10 * 60 * 1000

/** The text a message part shows, when it is a text part. */
function textOf(part: unknown): string {
  if (!part || typeof part !== 'object') return ''
  const { type, text } = part as { type?: unknown; text?: unknown }

  return type === 'text' && typeof text === 'string' ? text : ''
}

/**
 * The save reached the server: in that conversation, a message the person themselves sent around
 * the time of the request carries a link to exactly this post.
 */
export async function savedInConversation(row: AckRow): Promise<boolean> {
  const conversation = await getReadableConversation(row.sessionId, row.userId, row.teamId)

  if (!conversation) return false
  const recent = await agentMessages()
    .find({
      sessionId: row.sessionId,
      userId: conversation.userId,
      role: 'user',
      createdAt: { $gte: new Date(row.createdAt.getTime() - SAVE_WINDOW_MS) },
    })
    .sort({ index: -1 })
    .limit(5)
    .toArray()
  const link = new RegExp(
    `https://(?:www\\.)?(?:x|twitter)\\.com/[A-Za-z0-9_]{1,15}/status/${row.postId}(?![0-9])`,
  )
  const sentBy = (message: (typeof recent)[number]) => message.metadata?.sender.id ?? message.userId

  return recent.some(
    (message) =>
      sentBy(message) === row.userId && message.parts.some((part) => link.test(textOf(part))),
  )
}

export function liveAckDeps(): AckDeps {
  const store = mongoBotTokenStore()
  const links = mongoXLinkStore()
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
    linkedXUser: async (userId) => (await links.get(userId))?.xUserId ?? null,
    schedule: (run, ms) => {
      const timer = setTimeout(run, ms)

      timer.unref?.()
    },
  }
}
