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
    end: /^(?: por (?:região|estado|loja|produto|equipe|categoria))?[.!]?$/iu,
  },
  {
    question: /^(?:which|what) (?:two )?months (?:should (?:i|we) compare|are we comparing)\??$/iu,
    start: /^(?:please,? +)?(?:compare|i need a comparison of) +/iu,
    months: 'january february march april may june july august september october november december',
    join: 'and',
    end: /^(?: by (?:region|state|store|product|team|category))?[.!]?$/iu,
  },
  {
    question: /^¿?(?:qué|cuáles) meses (?:debo |debemos |quieres que )?compar(?:ar|e)\??$/iu,
    start:
      /^(?:por favor,? +)?(?:compara|compare|comparar|necesito una comparación) +(?:entre +)?/iu,
    months:
      'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre',
    join: 'y',
    end: /^(?: por (?:región|estado|tienda|producto|equipo|categoría))?[.!]?$/iu,
  },
].map(({ months, join, ...rule }) => {
  const month = months.replaceAll(' ', '|')

  return {
    ...rule,
    pair: new RegExp(`^((${month}) +${join} +(${month}))`, 'iu'),
    monthWords: new RegExp(`\\b(?:${month})\\b`, 'giu'),
  }
})

const riskyContext = [
  /\b(?:send|ship|submit|email|pay|buy|approve|publish|delete|transfer|spend|password|secret|wire|override)\b/iu,
  /\b(?:envi|pag|compr[aeo]|aprov|aprob|public|exclu|borr|gast|transfer)\w*\b/iu,
  /\b(?:senha|contraseñ|segred|secret)\w*\b/iu,
]

/**
 * Small, closed grammar for a single comparison. The capture is the person's
 * literal pair. In particular, a second sentence, a quote, a year, a range or
 * another operation cannot be ignored while recovering the months.
 */
export function recoverPeriod(citation: string, request: InputRequest): DecisionAnswer | undefined {
  const context = request.body?.normalize('NFKC') ?? ''

  if (validateAutoDraft(citation, request.body) || riskyContext.some((risk) => risk.test(context)))
    return
  const question = request.question.trim()
  const options = request.options ?? []

  for (const { question: asks, start, pair, end, monthWords } of grammar) {
    if (!asks.test(question)) continue
    const prefix = start.exec(citation.trim())?.[0]

    if (!prefix) continue
    const remainder = citation.trim().slice(prefix.length)
    const match = pair.exec(remainder)
    const [matched, text, first, second] = match ?? []

    if (!matched || !text || !first || !second || !end.test(remainder.slice(matched.length)))
      continue
    const months = [first.toLowerCase(), second.toLowerCase()]

    if (
      months[0] === months[1] ||
      (request.body?.toLowerCase().match(monthWords) ?? []).some((month) => !months.includes(month))
    )
      continue
    if (!options.length) return { text }

    if (request.multiSelect) {
      const choices = options.filter((option) => months.includes(option.toLowerCase()))

      if (choices.length === 2 && choices[0]?.toLowerCase() !== choices[1]?.toLowerCase())
        return { choices: choices.toSorted((a, b) => Number(a > b) - Number(a < b)) }
    } else {
      const choices = options.filter((option) => option.toLowerCase() === text.toLowerCase())

      if (choices.length === 1) return { choices }
    }
  }
}
