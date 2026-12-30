import { recallAlternatives } from '@/mexerica/memory-guidance'
import {
  isRecallInquiry,
  namedRecallSubject,
  recallFollowUpWords,
} from '@/mexerica/memory-recall-language'

import { agentMemories } from './shared'

import type { AgentMemoryRecord } from '../types'
import type { Document, Filter } from 'mongodb'

export const noRelevantSubjects: Filter<AgentMemoryRecord> = { _id: { $in: [] } }

/** If either field names another entity or an ambiguous one, the whole record is out. */
export function recordAboutSubject(
  { title, text }: Pick<AgentMemoryRecord, 'title' | 'text'>,
  subject: string,
) {
  return namedRecallSubject([title, text].filter(Boolean).join('\n')) === subject
}

export function rankRecallQuery(
  query: string,
  subjectWords: string[],
  terms: (text: string, limit: number) => string[],
) {
  const original = query.slice(0, 2048)
  const alternatives = recallAlternatives(query)
  const broad = query.trimStart().startsWith('/')
    ? []
    : terms([original, ...alternatives].join(' '), 18)
  const count = (words: string[]) => ({ $size: { $setIntersection: ['$recallTerms', words] } })

  if (!subjectWords.length || !broad.length) return { words: broad, rank: count(broad) }
  const detail = recallFollowUpWords(query)

  if (!detail && !isRecallInquiry(query)) return { words: broad, rank: count(broad) }
  const generic = new Set([
    ...subjectWords,
    'cliente',
    'projeto',
    'campanha',
    'quem',
    'quanto',
    'quando',
    'ate',
  ])
  const distinctive = (words: string[]) => words.filter((word) => !generic.has(word))
  const exact = distinctive(terms(original, 18))
  const synonyms = distinctive(terms([...alternatives, ...(detail ?? [])].join(' '), 18))
  const focus = [...new Set([...exact, ...synonyms])]
  const words = focus.length ? focus : broad
  const rank = { $add: [{ $multiply: [count(exact), words.length + 1] }, count(words)] }

  return { words, rank }
}

/** Bound this optional check and use the same proved records in both ranking branches. */
export async function recallSubjectScope(
  filter: Filter<AgentMemoryRecord>,
  subject: string,
  words: string[],
  rank: Document,
): Promise<Filter<AgentMemoryRecord>> {
  const candidates = await agentMemories()
    .aggregate<AgentMemoryRecord>(
      [
        { $match: { ...filter, recallTerms: { $all: words } } },
        { $project: { title: 1, text: 1, revision: 1, updatedAt: 1, hits: rank } },
        { $sort: { hits: -1, updatedAt: -1, _id: -1 } },
        { $limit: 128 },
      ],
      { timeoutMS: 70, allowDiskUse: false },
    )
    .toArray()
  const refs = candidates
    .filter((row) => recordAboutSubject(row, subject))
    .map((row) => ({
      _id: row._id,
      revision: row.revision ?? { $exists: false },
      updatedAt: row.updatedAt,
    }))

  return refs.length ? { $or: refs } : noRelevantSubjects
}
