// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the notebook store plus quoted channel posts */
import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'
import { z } from 'zod'

import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { redactSecrets } from '@/lib/secrets/scan'
import { digest, lockMemoryPreferences } from '@/mexerica/memory-control/settings'
import { searchHybrid } from '@/mexerica/memory-hybrid/search'
import { singularPortuguese } from '@/mexerica/portuguese-terms'

import { audienceOffer, confirmed, unavailable, visible } from './access'

import type { Decision, DecisionSnapshot } from '@/mexerica/projects/decision'
import type { HybridVector } from '@/mexerica/memory-hybrid/rank'
import type { DeadlineCheck } from '@/mexerica/projects/agreements/service'

import type { Grant, Resolve } from './access'
import type { ClientSession, Filter, UpdateFilter } from 'mongodb'

export const inputSchema = z
  .object({
    kind: z.enum(['note', 'decision', 'summary', 'deadline', 'responsibility', 'pending']),
    text: z.string().trim().min(1).max(2000),
    expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict()
type Input = z.infer<typeof inputSchema>
type State = 'active' | 'expired' | 'forgotten'

export type NotebookEntry = Pick<
  Grant,
  'teamId' | 'target' | 'readers' | 'invited' | 'publicEpoch' | 'source'
> & {
  _id: string
  conversationObjectId?: NonNullable<Grant['conversationObjectId']>
  authorId: string
  editorId?: string
  origin: 'bot' | 'human'
  hashes: string[]
  words: string[]
  kind: Input['kind']
  text: string
  createdAt: Date
  updatedAt: Date
  expiresAt: Date | null
  forgottenAt: Date | null
  version: number
  purged?: boolean
  hybridVector?: HybridVector
  /** A project's notebook (MEP-501), read by the project; "me" is sealed by the author's device. */
  audience?: 'project' | 'me'
  projectId?: string
  deadlineCheck?: DeadlineCheck
  sealed?: true
  decision?: Decision
  decisionSubject?: string
  decisionReason?: string
  decisionHistory?: DecisionSnapshot[]
  restoredFrom?: number
  /** Someone else's channel post the owner copied in: data, never the owner's words. */
  quote?: { sessionId: string; messageId: string }
} & Partial<Record<'ciphertext' | 'nonce' | 'keyId' | 'alg', string>>

export const entries = () => db().collection<NotebookEntry>('mexerica_notebook_entries')
let ready: Promise<unknown> | undefined

export function indexes() {
  // A unique multikey index includes prior spellings and tombstones. An edit
  // cannot silently make the old assertion eligible for automatic reentry.
  ready ??= entries()
    .createIndexes([
      { key: { hashes: 1 }, unique: true },
      { key: { teamId: 1, target: 1, updatedAt: -1 } },
      {
        key: { teamId: 1, projectId: 1, decisionSubject: 1 },
        unique: true,
        partialFilterExpression: {
          kind: 'decision',
          audience: 'project',
          forgottenAt: null,
          decisionSubject: { $type: 'string' },
        },
      },
      {
        key: { teamId: 1, 'deadlineCheck.approvedBy': 1, 'deadlineCheck.approvedAt': -1, _id: 1 },
        partialFilterExpression: { 'deadlineCheck.approvedBy': { $exists: true } },
      },
    ])
    .catch((error: unknown) => {
      ready = undefined
      throw error
    })

  return ready
}

export const normalize = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\p{Cf}\p{M}]/gu, '')
    .toLowerCase()
export const terms = (text: string) => [
  ...new Set(
    (normalize(text).match(/[\p{L}\p{N}]+/gu) ?? []).map(
      (word) => singularPortuguese(word) ?? word,
    ),
  ),
]
const conflict = (): never => {
  throw new AppError(409, 'conflict', 'Duplicate, forgotten or changed notebook entry')
}
const denied = (): never => {
  throw new AppError(403, 'forbidden', 'Not allowed in this notebook')
}

async function fields(grant: Grant, input: Input) {
  if (!grant.canWrite || (grant.source && grant.scope !== 'bot')) denied()
  if ((await redactSecrets(input.text)).matches.length)
    throw new AppError(400, 'invalid_request', 'Remove credentials from the notebook entry')
  const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null

  if (
    (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now())) ||
    (grant.scope === 'channel' && input.kind === 'note')
  )
    throw new AppError(400, 'invalid_request', 'Invalid notebook kind or expiry')

  return {
    kind: input.kind,
    text: input.text,
    words: terms(input.text),
    expiresAt,
    forgottenAt: null,
    editorId: grant.userId,
    updatedAt: new Date(),
  }
}

function hash(grant: Grant, input: Input) {
  // Scope to the original audience member so duplicates cannot be used to
  // discover another member's inaccessible history.
  const text = normalize(input.text)
    .replace(/[\p{P}\s]+/gu, ' ')
    .trim()

  const author = grant.scope === 'bot' ? grant.userId : grant.actor

  return digest(grant.target, author, text || input.text)
}

function summary(grant: Grant, row: NotebookEntry) {
  const canManage = grant.canWrite && (grant.owner || row.authorId === grant.userId)

  return {
    id: row._id,
    kind: row.kind,
    text: row.text,
    version: row.version,
    authorId: row.authorId,
    origin: row.origin,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    forgottenAt: row.forgottenAt?.toISOString() ?? null,
    canManage,
    share: canManage ? audienceOffer(grant, row) : undefined,
    ...(row.quote ? { quoted: true } : {}),
  }
}

export async function search(resolve: Resolve, query = '', state: State = 'active') {
  const grant = await confirmed(resolve)

  if (grant.source && state !== 'active') denied()
  const limit = grant.source ? 5 : 100
  const scope = async (refresh?: boolean): Promise<Filter<NotebookEntry>> => ({
    ...visible(refresh ? await confirmed(resolve, grant) : grant),
    ...(state !== 'active' && !grant.owner ? { authorId: grant.userId } : {}),
    ...(state === 'forgotten'
      ? { forgottenAt: { $ne: null } }
      : {
          forgottenAt: null,
          ...(state === 'expired'
            ? { expiresAt: { $lte: new Date() } }
            : { $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] }),
        }),
  })
  const found = await searchHybrid<NotebookEntry>({
    collection: entries(),
    scope,
    viewer: JSON.stringify([grant.teamId, grant.userId]),
    limit,
    query: state === 'active' ? query : '',
    fields: { text: 1 },
    text: (row) => row.text,
    lexical: (filter) =>
      entries()
        .find(
          { ...filter, ...(query.trim() ? { words: { $all: terms(query) } } : {}) },
          { projection: { hybridVector: 0 } },
        )
        .sort({ updatedAt: -1 })
        .limit(limit)
        .toArray(),
  })

  await confirmed(resolve, grant)

  return found
    .filter((row) => state !== 'active' || !row.expiresAt || row.expiresAt.getTime() > Date.now())
    .map((row) => summary(grant, row))
}

async function commit<T>(
  resolve: Resolve,
  write: (grant: Grant, session: ClientSession) => Promise<T>,
) {
  const grant = await confirmed(resolve)

  if (!grant.canWrite) denied()
  let result!: T

  try {
    await withTransaction(async (session) => {
      if (!(await lockMemoryPreferences(grant, grant.sessionId, session))) denied()
      result = await write(grant, session)
      // Read live state outside the transaction snapshot. A concurrent removal,
      // cancellation or pause rolls back the staged write.
      await confirmed(resolve, grant)
    })
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) conflict()
    throw error
  }
  await confirmed(resolve, grant)

  return result
}

export async function create(resolve: Resolve, input: Input, quote?: NotebookEntry['quote']) {
  await indexes()

  return commit(resolve, async (grant, session) => {
    const row: NotebookEntry = {
      _id: randomUUID(),
      teamId: grant.teamId,
      target: grant.target,
      conversationObjectId: grant.conversationObjectId,
      authorId: grant.userId,
      ...(grant.source ? { source: grant.source } : {}),
      origin: grant.source ? 'bot' : 'human',
      readers: grant.readers,
      invited: grant.invited,
      publicEpoch: grant.publicEpoch,
      hashes: [hash(grant, input)],
      ...(quote ? { quote } : {}),
      version: 1,
      createdAt: new Date(),
      ...(await fields(grant, input)),
    }

    await entries().insertOne(row, { session })

    return summary(grant, row)
  })
}

export async function change(
  resolve: Resolve,
  id: string,
  version: number,
  action: Input | 'forget' | 'purge' | { audience: string },
) {
  return commit(resolve, async (grant, session) => {
    if (grant.source) denied()
    const filter = { ...visible(grant), _id: id }
    const before = await entries().findOne(filter, { session })

    if (!before) unavailable()
    if (!grant.owner && grant.userId !== before.authorId) denied()
    if (before.version !== version) conflict()
    const cas = { ...filter, version }

    if (action === 'purge') {
      if (!before.forgottenAt) conflict()
      // Preserve only scope, lifecycle references and duplicate suppression.
      const keep = { teamId: 1, target: 1, authorId: 1, hashes: 1, conversationObjectId: 1 }
      const changed = await entries().updateOne(
        cas,
        [{ $project: { ...keep, purged: { $literal: true } } }],
        { session },
      )

      if (!changed.modifiedCount) conflict()

      return { ok: true }
    }
    const meta = { updatedAt: new Date(), editorId: grant.userId }
    let update: UpdateFilter<NotebookEntry>

    if (action === 'forget') {
      if (before.forgottenAt) conflict()
      update = { $set: { forgottenAt: meta.updatedAt, ...meta } }
    } else if ('audience' in action) {
      if (grant.scope !== 'channel') denied()
      if (audienceOffer(grant, before)?.audience !== action.audience) conflict()
      const { readers, invited, publicEpoch } = grant

      update = { $set: { ...meta, readers, invited, publicEpoch } }
    } else
      update = { $set: await fields(grant, action), $addToSet: { hashes: hash(grant, action) } }
    if (action === 'forget' || (typeof action === 'object' && 'text' in action))
      update.$unset = { hybridVector: '' }
    const row = await entries().findOneAndUpdate(
      cas,
      { ...update, $inc: { version: 1 } },
      { session, returnDocument: 'after' },
    )

    if (!row) return conflict()

    return action === 'forget' ? { ok: true } : { item: summary(grant, row) }
  })
}
