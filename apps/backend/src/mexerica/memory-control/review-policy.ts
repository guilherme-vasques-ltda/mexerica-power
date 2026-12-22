type ReviewRestrictions = {
  paused: boolean
  temporaryTasks: string[]
  ignoredSources: string[]
}

export type { ReviewRestrictions }

export function allows(p: ReviewRestrictions, id: string) {
  return !p.paused && !p.temporaryTasks.includes(id) && !p.ignoredSources.includes(id)
}

export const canonicalReviewText = (text: string) =>
  text.trim().replace(/\s+/gu, ' ').toLowerCase().replace(/[.!]$/u, '')

const MEANING_WORDS = new Set(
  [
    // Portuguese, without accents.
    'nao nunca jamais nem sem nenhum nenhuma nada exceto salvo so somente apenas',
    // English. The n't suffix and "cannot" count as "not".
    'not no never none neither nor without except unless only',
  ].flatMap((words) => words.split(' ')),
)

/** Whole words that negate or restrict a sentence, ignoring case and accents. */
export function meaningWords(text: string): Set<string> {
  const folded = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/n['’]t\b|\bcannot\b/gu, ' not')
  const words = (folded.match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => MEANING_WORDS.has(word))

  return new Set(/\ba\s+menos\s+que\b/u.test(folded) ? [...words, 'a menos que'] : words)
}

/** Errs on the side of not suggesting: a neutral "only" also tells two texts apart. */
export function sameMeaning(a: string, b: string): boolean {
  return meaningWords(a).symmetricDifference(meaningWords(b)).size === 0
}
