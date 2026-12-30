import { validateAutoDraft } from './autopilot-auto-policy'

import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { DecisionAnswer } from '@/lib/agent/decision-channel-reply'

const grammar = [
  {
    question:
      /^(?:(?:quais|que) (?:os )?(?:dois )?meses (?:devo |devemos |vamos |quer que eu )?comparar|quais são os (?:dois meses|meses (?:da|para a) comparação))\??$/iu,
    start: /^(?:por favor,? +)?(?:compare|comparar|preciso de uma comparação) +(?:entre +)?/iu,
    months:
      'janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro',
    join: 'e',
    neutral: /^para comparar (?:os resultados|os dados|as vendas)/iu,
    end: /^(?: por (?:região|estado|loja|produto|equipe|categoria))?[.!]?$/iu,
  },
  {
    question: /^(?:which|what) (?:two )?months (?:should (?:i|we) compare|are we comparing)\??$/iu,
    start: /^(?:please,? +)?(?:compare|i need a comparison of) +/iu,
    months: 'january february march april may june july august september october november december',
    join: 'and',
    neutral: /^to compare (?:the results|the data|sales)/iu,
    end: /^(?: by (?:region|state|store|product|team|category))?[.!]?$/iu,
  },
  {
    question: /^¿?(?:qué|cuáles) meses (?:debo |debemos |quieres que )?compar(?:ar|e)\??$/iu,
    start:
      /^(?:por favor,? +)?(?:compara|compare|comparar|necesito una comparación) +(?:entre +)?/iu,
    months:
      'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre',
    join: 'y',
    neutral: /^para comparar (?:los resultados|los datos|las ventas)/iu,
    end: /^(?: por (?:región|estado|tienda|producto|equipo|categoría))?[.!]?$/iu,
  },
].map(({ months, join, ...rule }) => {
  const month = months.replaceAll(' ', '|')

  return {
    ...rule,
    pair: new RegExp(`^((${month}) +${join} +(${month}))`, 'iu'),
    singleMonth: new RegExp(`^(?:${month})$`, 'iu'),
  }
})

export const isPeriodQuestion = (question: string) =>
  grammar.some((rule) => rule.question.test(question.trim()))

function unambiguousOptions(
  options: string[],
  rule: (typeof grammar)[number],
  multiSelect: boolean | undefined,
) {
  const keys = options.map((option) => {
    const normalized = option.toLowerCase()

    if (multiSelect)
      return rule.singleMonth.exec(normalized)?.[0] === normalized ? normalized : undefined
    const [matched, , first, second] = rule.pair.exec(normalized) ?? []

    if (matched === normalized && first && second && first !== second)
      return first < second ? `${first}:${second}` : `${second}:${first}`

    return undefined
  })

  return keys.every((key) => key !== undefined) && new Set(keys).size === options.length
}

/**
 * Small, closed grammar for a single comparison. The capture is the person's
 * literal pair. In particular, a second sentence, a quote, a year, a range or
 * another operation cannot be ignored while recovering the months.
 */
export function recoverPeriod(citation: string, request: InputRequest): DecisionAnswer | undefined {
  if (validateAutoDraft(citation, request.body)) return
  const context = request.body?.trim() ?? ''
  const question = request.question.trim()
  const options = request.options ?? []

  for (const rule of grammar) {
    const { question: asks, start, pair, end, neutral } = rule

    if (!asks.test(question)) continue
    const neutralPrefix = neutral.exec(context)?.[0]

    if (context && (!neutralPrefix || !end.test(context.slice(neutralPrefix.length)))) continue
    const prefix = start.exec(citation.trim())?.[0]

    if (!prefix) continue
    const remainder = citation.trim().slice(prefix.length)
    const match = pair.exec(remainder)
    const [matched, text, first, second] = match ?? []

    if (!matched || !text || !first || !second || !end.test(remainder.slice(matched.length)))
      continue
    const months = [first.toLowerCase(), second.toLowerCase()]

    if (months[0] === months[1]) continue
    if (!options.length) return { text }
    if (!unambiguousOptions(options, rule, request.multiSelect)) continue

    if (request.multiSelect) {
      const choices = options.filter((option) => months.includes(option.toLowerCase()))

      if (choices.length === 2)
        return { choices: choices.toSorted((a, b) => Number(a > b) - Number(a < b)) }
    } else {
      const choices = options.filter((option) => option.toLowerCase() === text.toLowerCase())

      if (choices.length === 1) return { choices }
    }
  }
}
