// A way of working a Bot offered to keep (MEP-1561). Until the person accepts, it is only a
// question on their screen: no search reads it and it expires. Accepting makes it a candidate
// in Methods, where the three confirmations and the approval still decide.
import { randomBytes } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { canonicalReviewText } from '@/mexerica/memory-control/review-policy'
import {
  allows,
  digest,
  lockedPreferences,
  preferences,
  stale,
} from '@/mexerica/memory-control/settings'

import { revokeSelected } from './revoke'

import type { Owner } from '@/mexerica/memory-control/settings'

/** Offered by the Bot in the conversation, or by a review of finished work (MEX-694). */
export type ProposalOrigin = 'chat' | 'review'
export type MethodDraft = { title: string; summary: string; rules: string[] }
export type MethodProposal = Owner &
  Partial<Omit<MethodDraft, 'rules'>> & {
    _id: string
    /** The conversation the person sees it in. */
    sessionId: string
    turnKey: string
    origin: ProposalOrigin
    state: 'proposed' | 'applied' | 'dismissed'
    revision: number
    rules: string[]
    ruleHashes: string[]
    createdAt: Date
    updatedAt: Date
    expiresAt?: Date
  }
export type ProposalOutcome = 'SHOWN' | 'MERGED' | 'ALREADY' | 'FULL'

export const MAX_RULES = 12
export const MAX_METHOD_TEXT = 4000
const MAX_REFUSALS = 3
const TTL_MS = 14 * 24 * 60 * 60 * 1000
const ATTEMPTS = 5

export const methodProposals = () => db().collection<MethodProposal>('mexerica_method_proposals')
export const methodText = (rules: string[]) => rules.join('\n')

const duplicateKey = (error: unknown) => error instanceof MongoServerError && error.code === 11000

export async function indexMethodProposals() {
  await Promise.all([
    methodProposals().createIndex({ userId: 1, teamId: 1, sessionId: 1, state: 1 }),
    methodProposals().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    // One open proposal per conversation, also when two calls arrive at once.
    methodProposals().createIndex(
      { userId: 1, teamId: 1, sessionId: 1 },
      { unique: true, partialFilterExpression: { state: 'proposed' } },
    ),
  ])
}

export async function proposeMethod(
  owner: Owner,
  source: Pick<MethodProposal, 'sessionId' | 'turnKey' | 'origin'>,
  draft: MethodDraft,
): Promise<ProposalOutcome> {
  const { userId, teamId } = owner
  const { sessionId } = source
  const incoming = new Map(
    draft.rules.map((rule) => [digest(userId, teamId, canonicalReviewText(rule)), rule]),
  )

  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    // The database clears expired rows about once a minute; until then they must not count.
    await methodProposals().deleteMany({
      userId,
      teamId,
      state: 'proposed',
      expiresAt: { $lte: new Date() },
    })
    const known = await methodProposals().findOne(
      { userId, teamId, ruleHashes: { $all: [...incoming.keys()] } },
      { projection: { _id: 1 } },
    )

    if (known) return 'ALREADY'
    const rows = await methodProposals().find({ userId, teamId, sessionId }).toArray()
    const answered = rows.filter((row) => row.state !== 'proposed')

    if (
      answered.some((row) => row.turnKey === source.turnKey) ||
      answered.filter((row) => row.state === 'dismissed').length >= MAX_REFUSALS
    )
      return 'ALREADY'
    const open = rows.find((row) => row.state === 'proposed')
    const added = [...incoming].filter(([hash]) => !open?.ruleHashes.includes(hash))
    const rules = [...(open?.rules ?? []), ...added.map(([, rule]) => rule)]

    if (rules.length > MAX_RULES || methodText(rules).length > MAX_METHOD_TEXT) return 'FULL'
    const now = new Date()
    const next = {
      ...source,
      title: draft.title,
      summary: draft.summary,
      rules,
      ruleHashes: [...(open?.ruleHashes ?? []), ...added.map(([hash]) => hash)],
      updatedAt: now,
      expiresAt: new Date(now.getTime() + TTL_MS),
    }

    if (open) {
      const merged = await methodProposals().updateOne(
        { _id: open._id, state: 'proposed', revision: open.revision },
        { $set: next, $inc: { revision: 1 } },
      )

      if (merged.matchedCount) return 'MERGED'
      continue
    }
    try {
      await methodProposals().insertOne({
        // Never reused, so an old screen cannot answer a later proposal.
        _id: randomBytes(32).toString('hex'),
        userId,
        teamId,
        state: 'proposed',
        revision: 1,
        createdAt: now,
        ...next,
      })

      return 'SHOWN'
    } catch (error) {
      if (!duplicateKey(error)) throw error
    }
  }

  return stale()
}

export async function openProposal(owner: Owner, sessionId: string) {
  const { userId, teamId } = owner

  if (!allows(await preferences(owner), sessionId)) return null
  const row = await methodProposals().findOne({
    userId,
    teamId,
    sessionId,
    state: 'proposed',
    expiresAt: { $gt: new Date() },
  })

  return row
    ? {
        id: row._id,
        revision: row.revision,
        origin: row.origin,
        title: row.title ?? '',
        summary: row.summary ?? '',
        rules: row.rules,
      }
    : null
}

/** Refusing drops the text and keeps the fingerprints, so the same rules are not offered again. */
const DISMISSED = {
  $set: { state: 'dismissed' as const, rules: [] },
  $unset: { title: '' as const, summary: '' as const, expiresAt: '' as const },
}

/** Repeating an answer that already landed is not an error, and never makes a second candidate. */
export async function answerProposal(owner: Owner, id: string, revision: number, accept: boolean) {
  const { userId, teamId } = owner
  const state = accept ? 'applied' : 'dismissed'

  await withTransaction(async (session) => {
    const row = await methodProposals().findOne({ _id: id, userId, teamId }, { session })

    if (!row) throw new AppError(404, 'not_found', 'Proposal not found')
    if (row.state === state) return
    if (row.state !== 'proposed' || row.revision !== revision) stale()
    if (accept && !(row.expiresAt && row.expiresAt > new Date())) stale()
    if (accept && !(await lockedPreferences(owner, row.sessionId, session))) stale()
    await methodProposals().updateOne(
      { _id: id },
      accept
        ? { $set: { state, updatedAt: new Date() }, $unset: { expiresAt: '' } }
        : { ...DISMISSED, $set: { ...DISMISSED.$set, updatedAt: new Date() } },
      { session },
    )
  })

  return { state }
}

export async function acceptedProposals({ userId, teamId }: Owner) {
  return methodProposals()
    .find({ userId, teamId, state: 'applied' })
    .sort({ updatedAt: -1 })
    .limit(100)
    .toArray()
}

/** Takes an accepted proposal out of Methods, with its confirmations, approval and Skill. */
export async function forgetProposal({ userId, teamId }: Owner, id: string) {
  await withTransaction(async (session) => {
    const forgotten = await methodProposals().updateOne(
      { _id: id, userId, teamId, state: 'applied' },
      DISMISSED,
      { session },
    )

    if (!forgotten.matchedCount) stale()
    await revokeSelected({ userId, teamId, source: 'personal', memoryId: id }, session)
  })
}
