import { personalQuestion } from './memory-question'
import { groupScore } from './memory-question-terms'
import { normalize, terms } from './notebooks/terms'

// The text index weights titles more than bodies. If one shared title word
// fills the page, a record answering several parts can be below the cutoff.
// Probe the other words once, without exposing the wider candidate pool.
export function crowdedSearch(
  query: string,
  original: string[][][],
  rows: { title?: string; text: string }[],
  limit: number,
) {
  if (
    limit < 3 ||
    rows.length !== limit ||
    original.length < 3 ||
    !/^[\p{L} ]+\??$/u.test(query) ||
    /\b(?:nao|sem|exceto|nunca|nem|jamais|not|never|without|except)\b/u.test(normalize(query))
  )
    return
  const titles = rows.map(({ title }) => new Set(terms(title ?? '')))
  const shared = terms(query).filter(
    (word) => word.length >= 4 && titles.every((title) => title.has(word)),
  )

  if (!shared.length) return
  const { groups } = personalQuestion(query, true)
  const required = groups.filter((group) => group.flat().some((word) => shared.includes(word)))

  if (!required.length) return
  const score = ({ title, text }: { title?: string; text: string }) =>
    groupScore(groups, new Set(terms((title ?? '') + ' ' + text)))

  if (rows.some((row) => score(row) > 1)) return
  const missing = groups.filter(
    (group) => !group.some((option) => option.length === 1 && shared.includes(option[0] ?? '')),
  )
  const words = new Set(
    missing
      .flat()
      .flatMap((option) =>
        option.length === 1 && option[0] && option[0].length >= 4 ? option : [],
      ),
  )

  if (words.size < 2 || words.size > 18) return
  const names = terms(query.match(/(?<!\S)\p{Lu}\p{Ll}{2,}(?= |\?|$)/gu)?.join(' ') ?? '').filter(
    (word) => !/^(?:como|por|qual|quais|quem|quando|onde|quant[oa]s?)$/u.test(word),
  )

  return {
    keywords: [...words].join(' '),
    answers<T extends { title?: string; text: string }>(candidates: T[]) {
      const ranked = candidates.map((row) => {
        const words = new Set(terms((row.title ?? '') + ' ' + row.text))
        const matches =
          names.every((name) => words.has(name)) && groupScore(required, words) === required.length

        return { row, score: matches ? groupScore(groups, words) : 0 }
      })
      const best = Math.max(2, ...ranked.map((item) => item.score))

      return ranked.filter((item) => item.score === best).map((item) => item.row)
    },
  }
}
