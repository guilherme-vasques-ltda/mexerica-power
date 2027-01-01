import { escapeRegExp } from '@/lib/agent/db/shared'
import { implicitTerms } from '@/mexerica/memory-evidence'
import { recallAlternatives } from '@/mexerica/memory-guidance'
import { contentTerms, directQuestion, personalQuestion } from '@/mexerica/memory-question'
import {
  isRecallInquiry,
  namedRecallSubject,
  recallQuestionWords,
  recallSubjectBoundaryVerbs,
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
  subject?: string,
) {
  const { groups, extra } =
    !subject && directQuestion(query) ? personalQuestion(query) : { groups: [], extra: [] }
  const original = groups.length ? contentTerms(query) : query.slice(0, 2048)
  const expanded = groups.length ? implicitTerms(query, groups) : ''
  const alternatives = recallAlternatives(query)
  const broad = query.trimStart().startsWith('/')
    ? []
    : terms([original, ...alternatives, expanded, ...extra].join(' '), 18)
  const count = (words: string[]) => ({ $size: { $setIntersection: ['$recallTerms', words] } })

  // Synonyms aid recall, but must not crowd out a match on the subject itself
  // before the bounded candidate window is ranked.
  if (!subject && groups.length && expanded) {
    const primary = terms(original, 18)
    const rank = { $add: [count(broad), count(primary)] }

    return { words: broad, rank, groups }
  }
  if (!subjectWords.length || !broad.length) return { words: broad, rank: count(broad), groups }
  const detail = recallQuestionWords(query, subject)

  if (!detail && !isRecallInquiry(query)) return { words: broad, rank: count(broad), groups }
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
  // "Quem é o dono dessa entrega?" asks for the owner, not the delivery date.
  const related = detail ? [...detail, ...recallAlternatives(detail.join(' '))] : alternatives
  const synonyms = distinctive(terms(related.join(' '), 24))
  const exact = distinctive(terms(original, 18)).filter(
    (word) => !detail || synonyms.includes(word),
  )
  const focus = [...new Set([...exact, ...synonyms])]
  const words = focus.length ? focus : broad
  const rank = { $add: [{ $multiply: [count(exact), words.length + 1] }, count(words)] }

  return { words, rank, groups }
}

function canonicalLiteral(word: string) {
  // Mongo matches the original text. The parser accepts names stored in NFC or NFD.
  return word.replace(/\P{M}\p{M}*|\p{M}+/gu, (part) => {
    const composed = part.normalize('NFC')
    const decomposed = part.normalize('NFD')
    const upper = part.toUpperCase().normalize('NFC')
    const spellings = new Set([composed, decomposed])

    if (upper.length < composed.length && upper.toLowerCase() === composed) {
      spellings.add(upper)
    }

    return spellings.size === 1
      ? escapeRegExp(composed)
      : `(?:${[...spellings].map(escapeRegExp).join('|')})`
  })
}

const subjectBoundaryVerbs = recallSubjectBoundaryVerbs.map(canonicalLiteral).join('|')

function subjectMention(subject: string) {
  const [kind, ...words] = subject.split(' ')
  const name = words.map(canonicalLiteral).join(String.raw`[ \t]+`)
  const label = String.raw`(?<![\p{L}\p{M}\p{N}_])(?i:${escapeRegExp(kind ?? '')})(?:[ \t]*:[ \t]*|[ \t]+)`
  const joined = String.raw`(?![ \t]*[.:][\p{L}\p{M}\p{N}])`
  const end = String.raw`(?=[ \t]*(?:$|[,.;:!?)\]\r\n])|[ \t]+(?:${subjectBoundaryVerbs})(?![\p{L}\p{M}\p{N}]|[-'\x{2019}][\p{L}\p{M}\p{N}]))`

  return { $regex: `${label}(?i:${name})${joined}${end}` }
}

/** Bound this optional check and use the same proved records in both ranking branches. */
export async function recallSubjectScope(
  filter: Filter<AgentMemoryRecord>,
  subject: string,
  words: string[],
  rank: Document,
): Promise<Filter<AgentMemoryRecord>> {
  // Match the full name before ranking, so a longer name cannot fill the candidate limit.
  // Opted-in records already have the title and text we need; parsing below still proves the subject.
  const mention = subjectMention(subject)
  const candidates = await agentMemories()
    .aggregate<AgentMemoryRecord>(
      [
        { $match: { ...filter, recallTerms: { $all: words } } },
        { $match: { $or: [{ title: mention }, { text: mention }] } },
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
