// Where the @mexericabot connection lives: one row with the sealed OAuth tokens of the bot account,
// plus the short-lived PKCE starts of a connection in progress. Owned by the server, not a team.
import { db } from '@/lib/db'

import type { SealedValue } from '../whatsapp/session-crypto'

const BOT = 'bot'

export type BotTokenRow = {
  _id: typeof BOT
  botUserId: string
  username: string
  access: SealedValue
  refresh: SealedValue
  accessExpiresAt: Date
  /** Grows on every refresh, so a write from a stale read never lands. */
  version: number
  status: 'connected' | 'needs_reconnect'
  statusReason?: string
  connectedAt: Date
  connectedBy: string
  updatedAt: Date
  lockHolder?: string
  lockUntil?: Date
}

/** A sign-in to X in progress: the bot's (by an admin) or a person linking their own account. */
export type PendingConnection = {
  _id: string
  purpose: 'bot' | 'link'
  /** The admin, or the person linking. */
  userId: string
  /** The PKCE verifier, sealed like the tokens. */
  verifier: SealedValue
  challenge: string
  /** SHA-256 of the one-time value in the starting browser's cookie; unset until a browser claims it. */
  bindingHash?: string
  /** A bot start made from the app's admin panel: its browser holds a ticket, not an admin session. */
  ticket?: true
  expiresAt: Date
}

export type RefreshedTokens = Pick<BotTokenRow, 'access' | 'refresh' | 'accessExpiresAt'>

export type BotTokenStore = {
  read(): Promise<BotTokenRow | null>
  /** Takes the refresh lock for the row at `version`; false when another process holds it. */
  claimRefresh(version: number, holder: string, until: Date, now: Date): Promise<boolean>
  /** Writes the rotated pair and frees the lock, only if this holder still owns that version. */
  saveRefreshed(
    version: number,
    holder: string,
    tokens: RefreshedTokens,
    now: Date,
  ): Promise<boolean>
  release(holder: string): Promise<void>
  /** X refused the access token early: the next call refreshes it. */
  expireAccess(version: number): Promise<void>
  markNeedsReconnect(version: number, reason: string, now: Date): Promise<void>
  connect(row: Omit<BotTokenRow, '_id' | 'version'>): Promise<void>
  addPending(pending: PendingConnection): Promise<void>
  /**
   * Ties an unclaimed ticket start of this purpose to one browser; null once any browser claimed
   * it, it expired, or it is not such a start (which leaves it untouched).
   */
  claimPending(
    state: string,
    purpose: PendingConnection['purpose'],
    bindingHash: string,
    now: Date,
  ): Promise<PendingConnection | null>
  /** Returns and removes a start once; an expired one is gone. */
  takePending(state: string, now: Date): Promise<PendingConnection | null>
}

export const botTokens = () => db().collection<BotTokenRow>('mexerica_x_bot_tokens')
const pendings = () => db().collection<PendingConnection>('mexerica_x_bot_tokens')
const pendingId = (state: string) => `pending:${state}`

let indexed: Promise<unknown> | null = null

function ready() {
  indexed ??= pendings()
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch(() => {
      indexed = null
    })

  return indexed
}

export function mongoBotTokenStore(): BotTokenStore {
  return {
    read: () => botTokens().findOne({ _id: BOT }),

    async claimRefresh(version, holder, until, now) {
      const claimed = await botTokens().updateOne(
        {
          _id: BOT,
          version,
          status: 'connected',
          $or: [{ lockUntil: { $exists: false } }, { lockUntil: { $lte: now } }],
        },
        { $set: { lockHolder: holder, lockUntil: until } },
      )

      return claimed.modifiedCount === 1
    },

    async saveRefreshed(version, holder, tokens, now) {
      const saved = await botTokens().updateOne(
        { _id: BOT, version, lockHolder: holder },
        {
          $set: { ...tokens, version: version + 1, updatedAt: now },
          $unset: { lockHolder: '', lockUntil: '' },
        },
      )

      return saved.modifiedCount === 1
    },

    async release(holder) {
      await botTokens().updateOne(
        { _id: BOT, lockHolder: holder },
        { $unset: { lockHolder: '', lockUntil: '' } },
      )
    },

    async expireAccess(version) {
      await botTokens().updateOne({ _id: BOT, version }, { $set: { accessExpiresAt: new Date(0) } })
    },

    async markNeedsReconnect(version, reason, now) {
      await botTokens().updateOne(
        { _id: BOT, version },
        {
          $set: { status: 'needs_reconnect', statusReason: reason, updatedAt: now },
          $unset: { lockHolder: '', lockUntil: '' },
        },
      )
    },

    async connect(row) {
      const current = await botTokens().findOne({ _id: BOT }, { projection: { version: 1 } })

      await botTokens().replaceOne(
        { _id: BOT },
        { ...row, version: (current?.version ?? 0) + 1 },
        { upsert: true },
      )
    },

    async addPending(pending) {
      await ready()
      await pendings().insertOne({ ...pending, _id: pendingId(pending._id) })
    },

    async claimPending(state, purpose, bindingHash, now) {
      const claimed = await pendings().findOneAndUpdate(
        {
          _id: pendingId(state),
          purpose,
          ...(purpose === 'bot' ? { ticket: true } : {}),
          bindingHash: { $exists: false },
          expiresAt: { $gt: now },
        },
        { $set: { bindingHash } },
        { returnDocument: 'after' },
      )

      return claimed ? { ...claimed, _id: state } : null
    },

    async takePending(state, now) {
      const taken = await pendings().findOneAndDelete({ _id: pendingId(state) })

      return taken && taken.expiresAt > now ? { ...taken, _id: state } : null
    },
  }
}
