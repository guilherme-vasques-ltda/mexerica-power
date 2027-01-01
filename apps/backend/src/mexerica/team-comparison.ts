// One team can have separate rules for each named company. Keep literal queries,
// single compound names and names outside the coordinated list on the usual path.
import { relevantToQuestion } from './automatic-context'
import { directQuestion, focusedResults, questionGroups } from './memory-question'
import { normalize, terms } from './notebooks/terms'

function containsName(text: string, name: string) {
  const body = ' ' + normalize(text).replace(/[^\p{L}\p{N}]+/gu, ' ') + ' '

  return body.includes(' ' + normalize(name) + ' ')
}

// "Praia" by itself is not evidence about "Praia Norte", or vice versa.
// Match the whole coordinated name before case and accent folding.
function mentioned(text: string, name: string) {
  const expected = normalize(name)
  const body = text.replace(/\p{Lu}\p{Ll}{2,}(?: +\p{Lu}\p{Ll}{2,})+/gu, (compound) => {
    const words = normalize(compound).replace(/ +/gu, ' ')

    const legalName = words
      .replace(/^(?:para|pela|pelo|nas|nos|empresa|companhia|editora) /u, '')
      .replace(/ (?:ltda|inc|llc)$/u, '')

    return words === expected || legalName === expected ? compound : ' '
  })

  return containsName(body, name)
}

// A short team query often contains only a company and the document or
// transaction under review. Mongo's OR ranking can otherwise fill the whole
// page with records from another company before we get to inspect any of them.
const transactions = new Set(
  'contrato conta despesa compra reserva pagamento pedido orcamento fatura reembolso proposta cotacao solicitacao aditivo'.split(
    ' ',
  ),
)

function transaction(word: string) {
  return transactions.has(word.replace(/oes$/u, 'ao').replace(/s$/u, ''))
}
const role =
  /^(?:revisa|revisar|revisao|revisor(?:a)?|aprova|aprovar|aprovacao|aprovador(?:a)?|responsavel|responsaveis|equipe)$/u
const link =
  /^(?:quem|qual|o|a|de|da|do|das|dos|na|no|em|as|os|e|por|pela|pelo|empresa|companhia)$/u

export function singleTeamTopic(query: string) {
  if (!questionGroups(query).length) return
  const phrase = query.replace(/^(?:Quem|Qual) /u, '')
  const names = phrase.match(/(?<!\S)\p{Lu}\p{Ll}{2,}(?: +\p{Lu}\p{Ll}{2,})*(?= |[?!]|$)/gu)
  const name = names?.[0]

  if (!name || names?.length !== 1) return
  const parts = normalize(name).split(/ +/u)

  if (
    parts.length > 2 ||
    parts.some((word) => transaction(word) || role.test(word) || link.test(word))
  )
    return
  const words = normalize(phrase.replace(name, ' ')).match(/\p{L}+/gu) ?? []
  const topics = words.filter((word) => !role.test(word) && !link.test(word))
  const topic = topics[0]

  if (topics.length !== 1 || !topic || !transaction(topic)) return
  const key = topic.replace(/oes$/u, 'ao').replace(/s$/u, '')

  return {
    name,
    accepts(content: string) {
      return (
        mentioned(content, name) &&
        terms(content).some((word) => word.replace(/oes$/u, 'ao').replace(/s$/u, '') === key)
      )
    },
  }
}

export function comparisonRequest(raw: string) {
  // Only strip a known display instruction. Preserve an extra restriction,
  // negative, amount or identifier on the ordinary literal path.
  const query = raw.replace(/\? (?:responda|separe) por empresa[.!]?$/iu, '?')

  if (!questionGroups(query).length) return
  const subjects = [
    ...query.matchAll(
      /(?<= )(?:\p{Lu}\p{Ll}{2,}(?: (?:d[oae] )?\p{Lu}\p{Ll}{2,})*|\p{Lu}{2,6})(?= |[?.!]|$)/gu,
    ),
  ]
  const first = subjects[0]
  const last = subjects.at(-1)

  if (!first || !last || first === last) return
  const list = query.slice(first.index, last.index + last[0].length)
  const names = list.split(
    / (?:e|and|versus|vs) (?:[oa] )?(?:(?:d[ao]|n[ao]|em|de|at|the) )?(?:(?:empresa|companhia) )?/u,
  )

  if (names.length !== subjects.length || names.some((name, i) => name !== subjects[i]?.[0])) return
  const topic = query
    .replace(list, '')
    .trimEnd()
    .replace(/(?<! ) +([?.!])/u, '$1')
    .replace(/ (?:entre|empresas?|companhias?)(?=[?.!]|$)/u, '')

  if (
    !directQuestion(query) &&
    !normalize(topic)
      .split(/ +/u)
      .some((w) => transaction(w))
  )
    return

  return { query, list, names, topic }
}

export function comparisonPlan<T>(raw: string, rows: T[], text: (row: T) => string) {
  const request = comparisonRequest(raw)

  if (!request) return
  const { query, list, names, topic } = request
  const subject = questionGroups(topic).at(-1)
  const sides = names.map((name) => {
    const part = query.replace(list, name)
    const groups = questionGroups(part)
    const accepts = relevantToQuestion(part, false, groups)

    const relevant = rows.filter((row) => {
      const content = text(row)

      if (!mentioned(content, name) || !accepts(content)) return false
      if (!subject) return true
      // Matching the same reviewer verb for a different subject isn't a rule.
      const words = new Set(terms(content))

      return subject.some((option) => option.every((word) => words.has(word)))
    })
    // Keep a relevant exception even when another rule repeats more words
    // from the question. Score the complete clauses first.
    const main = focusedResults(part, relevant, text, groups)

    return [...new Set([...main, ...relevant])]
  })

  // Alternate the ranked lists before applying the tool's shared limit.
  const ordered = new Set<T>()

  for (let i = 0; i < rows.length; i++) {
    for (const side of sides) if (i < side.length) ordered.add(side[i]!)
  }
  const missing = names.filter((_, i) => !sides[i]?.length)
  const sparse = sides.findIndex((side) => side.length === 1)
  const gap =
    missing.length === 1
      ? missing[0]
      : sparse >= 0 && sides.some((side) => side.length > 2)
        ? names[sparse]
        : undefined
  const distinct = names.every((name, i) =>
    names.every((other, j) => i === j || !containsName(other, name)),
  )

  return {
    rows: [...ordered],
    lookup:
      names.length === 2 && distinct && gap && subject?.some((x) => x.length)
        ? { name: gap, topic }
        : undefined,
  }
}

export function teamComparison<T>(query: string, rows: T[], text: (row: T) => string) {
  return comparisonPlan(query, rows, text)?.rows
}
