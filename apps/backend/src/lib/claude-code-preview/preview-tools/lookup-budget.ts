// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { recallAlternatives, skipAutomaticRecall } from '@/mexerica/memory-guidance'

const misses = new Map<string, { attempts: Map<string, Set<string>>; time: number }>()
const digest = (text: string) => createHash('sha256').update(text).digest('hex')

/** Stop repeating failed topics, without blocking other work in a long turn. */
export function lookupBudget(key: string, query: string) {
  if (skipAutomaticRecall(query)) return
  const now = Date.now()
  const entry = misses.get(key)

  if (entry && now - entry.time > 60_000) misses.delete(key)
  const current = misses.get(key)
  const clean = query
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/gu, ' ')
  const exact = digest(clean)

  if (current?.attempts.has(exact)) return
  // Only keep fingerprints. Match a majority of meaningful query terms,
  // so a repeated project name alone does not exhaust a different subject.
  const words = [clean, ...recallAlternatives(clean)].flatMap(
    (q) => q.match(/[\p{L}\p{N}_.-]+/gu) ?? [],
  )
  const terms = new Set(
    words
      .filter(
        (word) => word.length > 2 && !['new', 'the', 'for', 'dos', 'das', 'para'].includes(word),
      )
      .slice(0, 32)
      .map(digest),
  )

  if (current && terms.size) {
    const related = [...current.attempts.values()].filter(
      (prior) => [...terms].filter((word) => prior.has(word)).length > terms.size / 2,
    )

    if (related.length >= 2) return
  }

  return (empty: boolean) => {
    if (!empty) return
    if (misses.size >= 2048 && !misses.has(key)) misses.delete(misses.keys().next().value ?? '')
    const state = misses.get(key) ?? { attempts: new Map<string, Set<string>>(), time: now }

    if (state.attempts.size >= 8) state.attempts.delete(state.attempts.keys().next().value ?? '')
    state.attempts.set(exact, terms)
    misses.set(key, state)
  }
}
