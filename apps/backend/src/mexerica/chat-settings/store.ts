import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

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

export type NewProposal = Omit<SettingProposal, '_id' | 'status' | 'createdAt' | 'expiresAt'>

export type ProposalStore = {
  create(proposal: NewProposal, now: Date, ttlMs: number): Promise<SettingProposal>
  get(id: string): Promise<SettingProposal | null>
  /** Open proposals of one conversation, to cap how many a Bot keeps open. */
  openCount(sessionId: string, now: Date): Promise<number>
  /** Moves an open, unexpired proposal of this person to `to`, once; null when it is not one. */
  claim(
    id: string,
    by: { userId: string; requestId: string; client?: string },
    to: 'executing' | 'refused',
    now: Date,
  ): Promise<SettingProposal | null>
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
  indexes ??= collection()
    .createIndex(
      { sessionId: 1, status: 1, expiresAt: 1 },
      { name: 'mexerica_chat_setting_proposals_open' },
    )
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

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
  async claim(id, by, to, now) {
    const _id = objectId(id)

    if (!_id) return null

    return await collection().findOneAndUpdate(
      { _id, forUserId: by.userId, status: 'open', expiresAt: { $gt: now } },
      {
        $set: {
          status: to,
          requestId: by.requestId,
          decidedBy: by.userId,
          decidedAt: now,
          ...(by.client ? { client: by.client.slice(0, 100) } : {}),
          ...(to === 'refused' ? { finishedAt: now } : {}),
        },
      },
      { returnDocument: 'after' },
    )
  },
  async finish(id, status, result, now) {
    const _id = objectId(id)

    if (!_id) return
    await collection().updateOne(
      { _id, status: 'executing' },
      { $set: { status, ...(result ? { result } : {}), finishedAt: now } },
    )
  },
}
