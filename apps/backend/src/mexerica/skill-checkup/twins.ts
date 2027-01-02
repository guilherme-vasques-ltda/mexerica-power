// Skills that say they do almost the same, so an Agent may pick the wrong one. Only names and
// descriptions are compared, on this server, without an AI.

export type Described = { name: string; description: string }

/** In the pairs tried, most that did the same scored more than this and most others less: a hint. */
const ALIKE = 0.4
/** From here on the two descriptions are the same text. */
const SAME = 0.95
/** Fewer words than this say too little to compare. */
const FEWEST_WORDS = 3
const segmenter = new Intl.Segmenter('und', { granularity: 'word' })

/** The words of a text without accents or endings, so "planilha" and "planilhas" are one. */
function wordsOf(text: string): Set<string> {
  const plain = text
    .normalize('NFKD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll(/[_-]/gu, ' ')
  const words = [...segmenter.segment(plain)]
    .filter(({ isWordLike }) => isWordLike)
    .map(({ segment }) => segment)

  return new Set(
    words
      .filter((word) => /[^\p{ASCII}]/u.test(word) || word.length > 2)
      .map((word) => word.slice(0, 6)),
  )
}

/**
 * Pairs that are alike, the closest first. A word most skills use counts for little. A skill alike
 * to several others is one of a family, written from the same model for different things.
 */
export function findTwins(skills: readonly Described[]): { a: string; b: string }[] {
  const all = skills.map(({ name, description }) => ({
    name,
    words: wordsOf(`${name} ${description}`),
  }))
  const uses = new Map<string, number>()

  for (const { words } of all) for (const word of words) uses.set(word, (uses.get(word) ?? 0) + 1)
  // A word only the two of them share weighs as much as one only a single skill has.
  const weight = (word: string) => Math.log(1 + all.length / Math.max(1, uses.get(word)! - 1))
  const size = (words: Iterable<string>) => [...words].reduce((sum, word) => sum + weight(word), 0)
  const pairs = all.flatMap((a, index) =>
    all.slice(index + 1).flatMap((b) => {
      if (Math.min(a.words.size, b.words.size) < FEWEST_WORDS) return []
      const score = size(a.words.intersection(b.words)) / size(a.words.union(b.words))

      return score >= ALIKE ? [{ a: a.name, b: b.name, score }] : []
    }),
  )
  const alikeTo = (name: string) => pairs.filter(({ a, b }) => a === name || b === name).length

  return pairs
    .filter(({ a, b, score }) => score >= SAME || (alikeTo(a) === 1 && alikeTo(b) === 1))
    .toSorted((x, y) => y.score - x.score)
    .map(({ a, b }) => ({ a, b }))
}
