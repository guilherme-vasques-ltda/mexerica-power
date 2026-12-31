// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MongoServerError, ObjectId } from 'mongodb'

import { relevantToQuestion, skipPersonalContext } from '@/mexerica/automatic-context'
import { bestAnswers } from '@/mexerica/memory-evidence'
import { searchHybrid } from '@/mexerica/memory-hybrid/search'
import { factQuery, ticketMention } from '@/mexerica/memory-question'
import { UNRESOLVED_RECALL_SUBJECT } from '@/mexerica/memory-recall-language'
import { singularPortuguese } from '@/mexerica/portuguese-terms'

import { memoryFreshness } from '../freshness'
import { segmentCjk } from '../search-text'

import { availableTo } from './availability'
import { lexicalRecall } from './personal-recall-lexical'
import {
  noRelevantSubjects,
  rankRecallQuery,
  recallSubjectScope,
  recordAboutSubject,
} from './personal-recall-subject'
import { recordText } from './search'
import { agentMemories, findSecretBearingContent, LIVE_RECORD_FILTER } from './shared'

import type { AgentMemoryRecord } from '../types'

type Owner = { userId: string; teamId: string }
type Mode = 'off' | 'profile' | 'relevant'
const SLOTS = 6

// Keep the index scoped to opted-in records. Matching is literal, accent-insensitive,
// with common Portuguese inflections and CJK segmentation, never arbitrary substrings.
const common = new Set(
  (
    'como para pode fazer quero minha meus minhas isso esse essa onde qual quais voce voces sobre ' +
    'tambem ainda esta agora mais vamos sim obrigado obrigada continua continue tudo certo ' +
    'the and this that those these there here what when where which how with for have please ' +
    'your about thanks thank yes from would could should will can you are'
  ).split(' '),
)

function terms(text: string, limit: number) {
  const values = new Set<string>()
  const folded = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const tokens = folded.match(/[\p{L}\p{N}]+/gu) ?? []

  for (const token of [...segmentCjk(folded).filter((word) => word.length > 1), ...tokens]) {
    if (token.length > 48 || !/\p{L}/u.test(token) || common.has(token)) continue
    if (token.length < 3 && !/\p{Script=Han}/u.test(token)) continue
    values.add(singularPortuguese(token) ?? token)
    if (values.size === limit) break
  }

  return [...values]
}

function personal({ userId, teamId }: Owner) {
  return {
    scope: 'personal' as const,
    ownerUserId: userId,
    teamId,
    restrictedToSessionId: { $exists: false },
    ...LIVE_RECORD_FILTER,
  }
}

function eligible(record: AgentMemoryRecord, mode: 'profile' | 'relevant') {
  return (
    Boolean(record.text.trim()) &&
    (mode === 'profile'
      ? record.type === 'fact' && record.text.length <= 400
      : record.text.length <= 1000)
  )
}

/** Consent belongs to the exact record. No value is inherited by a replacement or restore. */
export async function setPersonalRecall(
  input: Owner & { memoryId: string; mode: Mode },
): Promise<'ok' | 'missing' | 'invalid' | 'full'> {
  if (!input.userId || !input.teamId || !ObjectId.isValid(input.memoryId)) return 'missing'
  const collection = agentMemories()
  const filter = { ...personal(input), _id: new ObjectId(input.memoryId) }

  if (input.mode === 'off') {
    const result = await collection.updateOne(filter, {
      $unset: { profileSlot: '', recallTerms: '' },
    })

    return result.matchedCount ? 'ok' : 'missing'
  }
  const record = await collection.findOne({
    ...filter,
    $and: [await availableTo(input.userId, input.teamId)],
  })

  if (!record) return 'missing'
  if (
    !eligible(record, input.mode) ||
    (await findSecretBearingContent([record.text, record.title, record.keywords]))
  )
    return 'invalid'

  const expected = {
    ...filter,
    text: record.text,
    type: record.type,
    revision: record.revision ?? { $exists: false },
  }

  if (input.mode === 'relevant') {
    const recallTerms = terms([...(record.keywords ?? []), record.title, record.text].join(' '), 96)

    if (!recallTerms.length) return 'invalid'
    const result = await collection.updateOne(expected, {
      $set: { recallTerms },
      $unset: { profileSlot: '' },
    })

    return result.matchedCount ? 'ok' : 'missing'
  }
  if (record.profileSlot != null) return 'ok'

  return pin(expected)
}

async function pin(
  expected: ReturnType<typeof personal> & Pick<AgentMemoryRecord, '_id' | 'text' | 'type'>,
): Promise<'missing' | 'ok' | 'full'> {
  // Mongo's unique index rejects two records entering the same slot. A competing write
  // on this record can never occupy two slots because a slot is a field on the record.
  for (let profileSlot = 0; profileSlot < SLOTS; profileSlot++) {
    try {
      const result = await agentMemories().updateOne(expected, {
        $set: { profileSlot },
        $unset: { recallTerms: '' },
      })

      return result.matchedCount ? 'ok' : 'missing'
    } catch (error) {
      if (!(error instanceof MongoServerError && error.code === 11000)) throw error
    }
  }

  return 'full'
}

export async function hasPersonalRecall(
  owner: Owner,
  selected?: { id: string; mode: 'profile' | 'relevant'; text: string }[],
) {
  if (!owner.userId || !owner.teamId) return false
  const allowed = await availableTo(owner.userId, owner.teamId)

  if (selected) {
    if (!selected.length || selected.length > SLOTS + 2) return false
    // The visibility check is asynchronous. A concurrent revocation, supersede
    // or removal during that wait invalidates the block as a whole.
    const count = await agentMemories().countDocuments(
      {
        ...personal(owner),
        $and: [allowed],
        $or: selected.map(({ id, mode, text }) => ({
          text,
          _id: new ObjectId(id),
          ...(mode === 'profile'
            ? { profileSlot: { $exists: true } }
            : { recallTerms: { $exists: true } }),
        })),
      },
      { maxTimeMS: 150 },
    )

    return count === selected.length
  }
  const found = await agentMemories().findOne(
    {
      ...personal(owner),
      $and: [allowed],
      $or: [{ profileSlot: { $exists: true } }, { recallTerms: { $exists: true } }],
    },
    { projection: { _id: 1 }, maxTimeMS: 150 },
  )

  return Boolean(found)
}

const items = (records: AgentMemoryRecord[], mode: 'profile' | 'relevant', now = new Date()) =>
  records
    .filter((row) => eligible(row, mode))
    .map((row) => {
      const { stale } = memoryFreshness(row, now)

      return {
        id: row._id.toHexString(),
        mode,
        text: row.text,
        ...(row.updatedAt ? { updatedAt: row.updatedAt.toISOString().slice(0, 10) } : {}),
        ...(stale ? { stale: true } : {}),
      }
    })

export async function personalRecall(input: Owner & { query: string; subject?: string }) {
  if (!input.userId || !input.teamId || skipPersonalContext(input.query)) return []
  const eligibility = () => availableTo(input.userId, input.teamId).catch(() => {})
  const allowed = await eligibility()

  if (!allowed) return []
  const policyUnavailable = new Error('Personal recall policy unavailable')
  const filter = { ...personal(input), $and: [allowed] }
  const subject = input.subject
  const subjectWords = subject ? terms(subject, 12) : []
  const query = factQuery(input.query)
  const { words, rank, groups } = rankRecallQuery(query, subjectWords, terms, subject)
  const windowSize = groups.length ? 8 : 2
  const ticket = query.startsWith('/') ? undefined : ticketMention(query)
  const candidates = ticket
    ? { recallTerms: { $exists: true }, $or: [{ title: ticket.pattern }, { text: ticket.pattern }] }
    : { recallTerms: { $in: words } }
  const scoped =
    subject === UNRESOLVED_RECALL_SUBJECT
      ? noRelevantSubjects
      : subject
        ? await recallSubjectScope(filter, subject, subjectWords, rank).catch(
            () => noRelevantSubjects,
          )
        : undefined
  const projection = {
    type: 1,
    text: 1,
    categories: 1,
    updatedAt: 1,
    lastVerifiedAt: 1,
    profileSlot: 1,
    validUntil: 1,
    feedback: 1,
  }
  const [profile, relevant] = await Promise.all([
    agentMemories()
      .find({ ...filter, profileSlot: { $gte: 0, $lt: SLOTS } }, { projection, maxTimeMS: 150 })
      .sort({ profileSlot: 1 })
      .limit(SLOTS)
      .toArray(),
    (words.length || ticket) && scoped !== noRelevantSubjects
      ? searchHybrid<AgentMemoryRecord>({
          collection: agentMemories(),
          viewer: JSON.stringify([input.teamId, input.userId]),
          query,
          automatic: true,
          limit: windowSize,
          fields: { text: 1, title: 1 },
          text: recordText,
          projection: { ...projection, title: 1 },
          scope: async (refresh) => {
            const current = refresh || subject ? await eligibility() : allowed

            if (!current) throw policyUnavailable

            return {
              ...personal(input),
              $and: [current, ...(scoped ? [scoped] : [])],
              recallTerms: { $exists: true },
            }
          },
          lexical: (current) =>
            lexicalRecall(
              [
                { $match: { ...current, ...candidates } },
                {
                  $project: {
                    ...projection,
                    title: 1,
                    updatedAt: 1,
                    revision: 1,
                    hits: rank,
                  },
                },
                { $sort: { hits: -1, _id: -1 } },
                { $limit: windowSize },
              ],
              ticket?.number,
            ),
        }).catch((error: unknown) => {
          if (error === policyUnavailable) return []

          throw error
        })
      : [],
  ])

  const verified =
    scoped && subject ? relevant.filter((row) => recordAboutSubject(row, subject)) : relevant

  const matches = relevantToQuestion(query, Boolean(scoped))
  const selected = verified.filter((row) => matches(recordText(row)))
  const answers = bestAnswers(groups, selected, recordText).slice(0, 2)

  return [...items(profile, 'profile'), ...items(answers, 'relevant')]
}
