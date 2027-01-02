import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import type { Collection } from 'mongodb'

export type ProposalStatus = 'open' | 'executing' | 'done' | 'failed' | 'refused'

/** A change a Bot proposed in one conversation, kept with who decided it and how it ended. */
export type SettingProposal = {
  _id: ObjectId
  teamId: string
  sessionId: string
  /** The only person who may authorize it: the conversation's owner who was talking to the Bot. */
  forUserId: string
  setting: string
  key?: string
  botId: string
  /** The one setting it changes: two proposals with the same lock never run at once. */
  lock: string
  /** Set while it runs, so a unique index lets one proposal per setting run at a time. */
  running?: string
  /** Set once a card shows it: one card per proposal. */
  carded?: true
  targetName: string
  before: string
  beforeDisplay: string
  after: string
  afterDisplay: string
  status: ProposalStatus
  createdAt: Date
  expiresAt: Date
  /** The card that carried it, once decided. */
  requestId?: string
  decidedBy?: string
  decidedAt?: Date
  /** The app the decision came from, as it named itself. */
  client?: string
  /** The screen route's answer: its HTTP status and error code, never its body. */
  result?: { status: number; code?: string }
  finishedAt?: Date
}

export type NewProposal = Omit<
  SettingProposal,
  '_id' | 'status' | 'createdAt' | 'expiresAt' | 'running' | 'carded'
>

/** How long a run may hold its setting before another proposal may take it over. */
export const RUN_LEASE_MS = 15 * 60 * 1000
/** How long a decided card stays the server's to close, while its result is told to the Bot. */
export const PUBLISH_GRACE_MS = 60 * 1000

export type ProposalStore = {
  create(proposal: NewProposal, now: Date, ttlMs: number): Promise<SettingProposal>
  get(id: string): Promise<SettingProposal | null>
  /** Open proposals of one conversation, to cap how many a Bot keeps open. */
  openCount(sessionId: string, now: Date): Promise<number>
  /** Marks an open proposal as shown in a card, once; false when a card already shows it. */
  markCarded(id: string, now: Date): Promise<boolean>
  /**
   * Moves an open, unexpired proposal of this person to `to`, once; null when it is not one, and
   * 'busy' when another proposal for the same setting is running.
   */
  claim(
    id: string,
    by: { userId: string; requestId: string; client?: string },
    to: 'executing' | 'refused',
    now: Date,
  ): Promise<SettingProposal | null | 'busy'>
  /**
   * A card closed without its own decision (an older app's answer, a chat reply) takes its open
   * proposal down first; false while an authorized change runs, which then keeps the card.
   */
  release(id: string, now: Date): Promise<boolean>
  /** A decision its decider may no longer make, or an expiry not told, goes back to open. */
  reopen(id: string): Promise<void>
  /** Closes an open proposal past its time, once; false when it was decided meanwhile. */
  expire(id: string, now: Date): Promise<boolean>
  finish(
    id: string,
    status: 'done' | 'failed',
    result: SettingProposal['result'],
    now: Date,
  ): Promise<void>
}

const collection = (): Collection<SettingProposal> =>
  db().collection<SettingProposal>('mexerica_chat_setting_proposals')

let indexes: Promise<unknown> | undefined

function ensureIndexes() {
  // One command: two sent at once on a new collection can both answer ok and leave one index out.
  indexes ??= collection()
    .createIndexes([
      {
        key: { sessionId: 1, status: 1, expiresAt: 1 },
        name: 'mexerica_chat_setting_proposals_open',
      },
      {
        key: { running: 1 },
        name: 'mexerica_chat_setting_proposals_running',
        unique: true,
        partialFilterExpression: { running: { $type: 'string' } },
      },
    ])
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

/** A run in progress, or a decision just made whose result the server is still telling the Bot. */
export const held = (
  row: Pick<SettingProposal, 'status' | 'finishedAt' | 'decidedBy' | 'decidedAt' | 'result'> | null,
  now: Date,
) =>
  (row?.status === 'executing' && (row.decidedAt?.getTime() ?? 0) > now.getTime() - RUN_LEASE_MS) ||
  (row?.result?.code !== 'abandoned' &&
    (row?.status === 'done' ||
      row?.status === 'failed' ||
      (row?.status === 'refused' && row.decidedBy !== undefined)) &&
    (row.finishedAt?.getTime() ?? 0) > now.getTime() - PUBLISH_GRACE_MS)

const objectId = (id: string) =>
  ObjectId.isValid(id) && /^[0-9a-f]{24}$/u.test(id) ? new ObjectId(id) : null

export const mongoProposalStore: ProposalStore = {
  async create(proposal, now, ttlMs) {
    await ensureIndexes()
    const doc: SettingProposal = {
      ...proposal,
      _id: new ObjectId(),
      status: 'open',
      createdAt: now,
      expiresAt: new Date(now.getTime() + ttlMs),
    }

    await collection().insertOne(doc)

    return doc
  },
  async get(id) {
    const _id = objectId(id)

    return _id ? await collection().findOne({ _id }) : null
  },
  async openCount(sessionId, now) {
    return await collection().countDocuments({ sessionId, status: 'open', expiresAt: { $gt: now } })
  },
  async markCarded(id, now) {
    const _id = objectId(id)

    if (!_id) return false
    const result = await collection().updateOne(
      { _id, status: 'open', expiresAt: { $gt: now }, carded: { $exists: false } },
      { $set: { carded: true } },
    )

    return result.modifiedCount === 1
  },
  async claim(id, by, to, now) {
    const _id = objectId(id)

    if (!_id) return null
    await ensureIndexes()
    const row = await collection().findOne({ _id })

    if (!row) return null
    if (to === 'executing')
      // A run that never finished (its server went away) gives its setting back after the lease.
      await collection().updateMany(
        {
          running: row.lock,
          status: 'executing',
          decidedAt: { $lte: new Date(now.getTime() - RUN_LEASE_MS) },
        },
        {
          $set: { status: 'failed', result: { status: 0, code: 'abandoned' }, finishedAt: now },
          $unset: { running: '' },
        },
      )
    try {
      return await collection().findOneAndUpdate(
        { _id, forUserId: by.userId, status: 'open', expiresAt: { $gt: now } },
        {
          $set: {
            status: to,
            requestId: by.requestId,
            decidedBy: by.userId,
            decidedAt: now,
            ...(by.client ? { client: by.client.slice(0, 100) } : {}),
            ...(to === 'refused' ? { finishedAt: now } : { running: row.lock }),
          },
        },
        { returnDocument: 'after' },
      )
    } catch (error) {
      if (isDuplicateKey(error)) return 'busy'
      throw error
    }
  },
  async release(id, now) {
    const _id = objectId(id)

    if (!_id) return true
    const closed = await collection().updateOne(
      { _id, status: 'open' },
      {
        $set: {
          status: 'refused',
          result: { status: 0, code: 'answered_without_card' },
          finishedAt: now,
        },
      },
    )

    if (closed.modifiedCount === 1) return true
    // A run its server never finished gives the card back after the lease, as it gives the setting.
    await collection().updateOne(
      {
        _id,
        status: 'executing',
        decidedAt: { $lte: new Date(now.getTime() - RUN_LEASE_MS) },
      },
      {
        $set: { status: 'failed', result: { status: 0, code: 'abandoned' }, finishedAt: now },
        $unset: { running: '' },
      },
    )

    return !held(await collection().findOne({ _id }), now)
  },
  async reopen(id) {
    const _id = objectId(id)

    if (!_id) return
    await collection().updateOne(
      {
        _id,
        $or: [
          { status: { $in: ['executing', 'refused'] }, decidedBy: { $exists: true } },
          { status: 'failed', 'result.code': 'expired' },
        ],
      },
      {
        $set: { status: 'open' },
        $unset: {
          running: '',
          requestId: '',
          decidedBy: '',
          decidedAt: '',
          client: '',
          finishedAt: '',
          result: '',
        },
      },
    )
  },
  async expire(id, now) {
    const _id = objectId(id)

    if (!_id) return false
    const closed = await collection().updateOne(
      { _id, status: 'open', expiresAt: { $lte: now } },
      { $set: { status: 'failed', result: { status: 410, code: 'expired' }, finishedAt: now } },
    )

    return closed.modifiedCount === 1
  },
  async finish(id, status, result, now) {
    const _id = objectId(id)

    if (!_id) return
    await collection().updateOne(
      { _id, status: 'executing' },
      {
        $set: { status, ...(result ? { result } : {}), finishedAt: now },
        $unset: { running: '' },
      },
    )
  },
}
