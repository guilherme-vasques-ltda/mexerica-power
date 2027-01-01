// Question ranking is separate from the automatic personal profile.
import { grandparent } from './memory-attributes'
import { skipAutomaticRecall } from './memory-guidance'
import { semanticQuery } from './memory-hybrid/rank'
import {
  choices,
  constrainedQuestion,
  groupScore,
  journey,
  restrictedAnswer,
  synonyms,
} from './memory-question-terms'
import { recallFollowUpWords } from './memory-recall-language'
import { normalize, terms } from './notebooks/terms'

const filler = new Set(
  'i quem que qual quais como onde quando quanto o a os as um uma de do da dos das em na no nos nas ao aos para pra por pelo pela pelos pelas e meu minha meus minhas esta estou estao fica ficou foi sao vai ser podemos posso usamos fazemos faco pode acho preciso eu gente the a an what who when where how is are do does in of for to'.split(
    ' ',
  ),
)

// The automatic index uses OR. A possessive alone must not count as
// topical evidence or make a random lexical row win over a paraphrase.
export function directQuestion(query: string) {
  return (
    /^(?:qual|quais|quem|quando|onde|quanto|quantos|quantas|como|at[eé] que horas|a partir de que horas|em que|em qual|de quanto|com que|com quem|que)\b/iu.test(
      query,
    ) ||
    (query.endsWith('?') &&
      /(?:\b(?:qual|quais|quem|quando|onde|quanto|quantos|quantas|a que horas|de que maneira)|[.,] o que)\b/iu.test(
        query,
      ))
  )
}

export function contentTerms(query: string) {
  return normalize(query)
    .split(/\s+/u)
    .filter((word) => !filler.has(word) && word !== 'com')
    .join(' ')
}

export function questionGroups(query: string) {
  if (!semanticQuery(query) || skipAutomaticRecall(query)) return []
  const clean = normalize(query)
    .trim()
    .replace(/[?.!]{1,3}$/u, '')
    .replace(/\bsubir (em|para) producao\b/u, 'deploy producao')
    .replace(
      /^(?:como (?:mando|envio)|onde vai ser|(?:ate|a partir de) que horas|qual (?:o )?formato d[ao]s?|em que horario (?:posso )?marcar|como deve ser o tom d[ao]s?) /u,
      '',
    )

  if (!/^[\p{L} ]+$/u.test(clean) || clean.split(/ +/u).length > 20) return []
  const { body, required } = constrainedQuestion(clean)

  if (
    /\b(nao|sem|exceto|nunca|nem|jamais|apenas|somente|not|never|without|except|only)\b/u.test(body)
  )
    return []
  const words = body.split(/ +/u)
  const groups: string[][][] = []
  const travel = journey(body)

  // Reuse the four existing question types without resolving a previous turn.
  for (let n = Math.min(words.length, 7); n > 0; n--) {
    const prefix = words.slice(0, n).join(' ')
    const aspect = recallFollowUpWords(prefix) ?? recallFollowUpWords(`o ${prefix}`)

    if (!aspect) continue
    groups.push(aspect.map(terms))
    words.splice(0, n)
    break
  }
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!

    const phrase = [3, 2]
      .map((n) => words.slice(i, i + n).join(' '))
      .find((part) => part.includes(' ') && synonyms.has(part))

    // A preposition may start a meaningful phrase (for example, "em atraso").
    if (!phrase && (filler.has(word) || (travel && (word === 'ate' || word === 'pro')))) continue
    groups.push(travel?.get(word)?.map(terms) ?? choices(phrase ?? word, body))
    if (phrase) i += phrase.split(' ').length - 1
  }

  if (required && groups.length) groups.push(required.map(terms))

  return groups.length <= 10 ? groups : []
}

const nounPrefixes = new Set(
  'a as o os um uma da das de do dos na nas no nos por em para meu meus minha minhas quantas quantos'.split(
    ' ',
  ),
)

// Index terms are stored as written. For a personal question, compare ordinary
// singular/plural forms as ONE piece of evidence, without reindexing records
// or loosening notebook filters. Keep names, negations and exact syntax intact.
export function personalQuestion(query: string, keywords = false) {
  const extra: string[] = []

  if ((!keywords && !directQuestion(query)) || !semanticQuery(query))
    return { groups: questionGroups(query), extra }
  const clean = query.endsWith('?')
    ? query.replace(/[.,](?= )/gu, '').replace(/-(?:l[oa]s?|me|se|lhe)\b/gu, '')
    : query
  const folded = normalize(clean)
    .replace(/(?<=[a-z])-(?=[a-z])/gu, ' ')
    .replace(/\bcom quem\b/gu, 'quem')
  const career = /\b(?:mercado de trabalho|inicio (?:da|de) carreira)\b/u.exec(folded)?.[0]
  const groups = questionGroups(career ? folded.replace(career, 'emprego') : folded)

  if (groups.length < 2) return { groups, extra }
  const relative = grandparent(clean)

  if (relative) {
    extra.push('avo', relative)
    groups.push([['avo', relative]])
  }

  const words = folded.split(/[^a-z]+/u)
  const nouns = new Set(words.filter((_, i) => nounPrefixes.has(words[i - 1] ?? '')))
  const names = new Set(terms(query.match(/\p{Lu}\p{Ll}+/gu)?.join(' ') ?? ''))

  for (const group of groups) {
    const word = group[0]?.[0]

    if (!word || group.length !== 1 || group[0]?.length !== 1 || names.has(word)) continue
    if (word === 'emprego' && career) {
      group.push(terms(career), ['carreira'], ['cargo'])
      extra.push('emprego', 'carreira', 'cargo')
      continue
    }
    if (!nouns.has(word) && !(keywords && word.length >= 4)) continue
    let variant: string | undefined

    if (/^[a-z]{2,}[aeo]s?$/u.test(word) && !word.endsWith('ao'))
      variant = word.endsWith('s') ? word.slice(0, -1) : word + 's'
    else if (/^[a-z]{2,}(?:age|i)(?:m|ns)$/u.test(word))
      variant = word.endsWith('m') ? word.slice(0, -1) + 'ns' : word.slice(0, -2) + 'm'
    else if (keywords && /^[a-z]{3,}(?:al|ais)$/u.test(word))
      variant = word.endsWith('al') ? word.slice(0, -1) + 'is' : word.slice(0, -2) + 'l'

    if (variant) {
      group.push([variant])
      extra.push(variant)
    }
  }

  return { groups, extra }
}

// Only the retrieval key changes. Keep all instructions in the actual turn,
// and keep negations inside the question, where they change the fact sought.
export function factQuery(input: string) {
  return input
    .trim()
    .replace(/\?\s+(?:se n[ãa]o souber,? )?n[ãa]o (?:invente|adivinhe)[.!]?$/iu, '?')
    .replace(
      /\?\s+(?:n[ãa]o (?:execute|faça|faca|altere) nada|do not (?:execute|change|do) anything|take no action)[.!]?$/iu,
      '?',
    )
}

const ticketStart = String.raw`(?<![\p{L}\p{N}_.-])`
const ticketEnd = String.raw`(?![\p{L}\p{N}_-]|\.\d)`
const compoundEnd = String.raw`(?!/[\p{L}\p{N}_])` + ticketEnd

// Versioned IDs must match as a unit in personal memory. Other callers
// (notebook term filters) retain the simple ticket grammar.
const ticketBody = String.raw`[a-z]{2,12}-\d+`

export function ticketCodes(text: string, extended = false) {
  const body = extended
    ? String.raw`[a-z]{2,12}-[a-z]{0,6}\d+(?:[./]\d+|-[a-z0-9]+){0,4}`
    : ticketBody
  const pattern = new RegExp(ticketStart + body + (extended ? compoundEnd : ticketEnd), 'gu')

  const codes = text.toLowerCase().match(pattern)

  return codes && [...new Set(codes)]
}

// Match before Mongo limits the list. The code comes exclusively from the
// ASCII ticket grammar above, so no user regex syntax reaches the database.
export function ticketMention(query: string) {
  const codes = ticketCodes(query, true)

  if (codes?.length !== 1) return

  return {
    pattern: {
      $regex: ticketStart + codes[0]!.replaceAll('.', '\\.') + compoundEnd,
      $options: 'i',
    },
    number: /-([a-z]*\d+)/u.exec(codes[0]!)![1],
  }
}

// The database combines text terms with OR. Prefer full answers over partial
// matches and don't pad the response with rows about neighbouring subjects.
export function focusedResults<T>(
  query: string,
  rows: T[],
  text: (row: T) => string,
  groups = questionGroups(query),
) {
  const codes = ticketCodes(query, true)
  const code = codes?.length === 1 ? codes[0] : undefined

  if (code) return rows.filter((row) => ticketCodes(text(row), true)?.includes(code))
  // A name in a question is stronger evidence than a similar embedding.
  // Only use this for explicit interrogatives, not titles or code.
  if (
    semanticQuery(query) &&
    /^(quem|onde|qual|quanto|quando|como|posso|que|ate) /u.test(normalize(query))
  ) {
    const names = query
      .split(/\s+/u)
      .slice(1)
      .filter((word) => /^\p{Lu}\p{Ll}{2,}[?.!]?$/u.test(word))
    const required = terms(names.join(' ')).filter(
      (word) => !filler.has(word) && !synonyms.has(word),
    )

    if (required.length)
      rows = rows.filter((row) => {
        const words = new Set(terms(text(row)))

        return required.every((word) => words.has(word))
      })
  }
  const clean = normalize(query)
  const direct = /^(?:o que|quem|quando|onde|what|who|when|where) /u.test(clean)

  // A literal negative must match both the action and its subject.
  // Reorder existing results only. Never broaden a negative search.
  if (!groups.length && rows.length > 1 && direct && semanticQuery(query)) {
    const negative = /\b(?:nao|nunca|jamais|not|never) +[a-z]+\b/u.exec(clean)?.[0]

    if (negative) {
      const topics = terms(contentTerms(clean.replace(negative, '')))
      const annotated = rows.map((row) => {
        const body = normalize(text(row))
        const words = new Set(terms(body))
        const matches =
          topics.length > 0 &&
          topics.every((word) => words.has(word)) &&
          (' ' + body.replace(/[^a-z]+/gu, ' ') + ' ').includes(' ' + negative + ' ')

        return { row, matches }
      })

      return annotated
        .toSorted((a, b) => Number(b.matches) - Number(a.matches))
        .map(({ row }) => row)
    }
  }
  if (groups.length < 2) return rows
  const restricted = restrictedAnswer(query, groups)

  if (restricted) return rows.filter((row) => restricted(text(row)))
  if (rows.length < 2) return rows
  // Break a full topic tie only for affirmative questions. Keep the
  // negative fact, and ignore denials of actions outside the question.
  const actions = direct ? new Set(groups.flat(2)) : undefined
  const scored = rows.map((row) => {
    const body = text(row)
    const score = groupScore(groups, new Set(terms(body)))
    const denied =
      actions && score === groups.length
        ? Array.from(
            normalize(body).matchAll(/\b(?:nao|nunca|jamais|not|never) +([a-z]+)\b/gu),
          ).some((match) => actions.has(match[1]!))
        : false

    return { row, score, denied }
  })

  scored.sort((a, b) => b.score - a.score || Number(a.denied) - Number(b.denied))
  const full = scored.filter((item) => item.score === groups.length)

  return (full.length ? full : scored).map((item) => item.row)
}
