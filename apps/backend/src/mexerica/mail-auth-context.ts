const STRONG = [
  /\bcodigo (?:de |para )?(?:verificacao|acesso|seguranca|autenticacao|login|entrar)\b/u,
  /\b(?:senha (?:temporaria|de uso unico)|seguranca (?:de|do) (?:login|acesso))\b/u,
  /\b(?:verification|security|access|authentication) (?:code|passcode)\b/u,
  /\b(?:sign[ -]?in|log[ -]?in) (?:code|passcode|security)\b/u,
  /\bone[ -]time (?:pass[ -]?code|password|code|pin)\b/u,
  /\b(?:otp|2fa|mfa|(?:two|multi)[ -]factor authentication)\b/u,
]
const ACTIONS = new Set(['use', 'utilize', 'digite', 'insira', 'enter', 'type'])
const ARTICLES = new Set(['o', 'the', 'code', 'codigo'])
const USE_AFTER = [
  /^para (?:entrar|acessar|fazer login|confirmar o acesso)\b/u,
  /^to (?:sign in|log in|verify (?:your|the) (?:identity|account)|authenticate)\b/u,
]
const TRANSACTION = new Set([
  'pedido',
  'ordem',
  'order',
  'fatura',
  'invoice',
  'nota',
  'protocolo',
  'rastreio',
  'rastreamento',
  'tracking',
  'cupom',
  'coupon',
  'produto',
  'product',
  'sku',
  'cep',
  'zip',
  'cpf',
  'cnpj',
  'documento',
  'telefone',
  'phone',
  'ano',
  'year',
  'parcela',
  'installment',
])
const NUMBER_LABEL = new Set([
  'no',
  'n',
  'nr',
  'num',
  'numero',
  'number',
  'fiscal',
  'id',
  'code',
  'codigo',
])
const GAP_WORDS = new Set(['is', 'e', 'your', 'seu', 'o', 'the'])
const TIME = /^(?:segundos?|seconds?|secs?|minutos?|minutes?|mins?)$/u
const OTHER_UNIT = /^(?:horas?|hours?|dias?|days?|reais|dollars?|euros?)$/u
const VALIDITY = /\b(?:valid[oa]?|vence|expir[ae][a-z]*|validade)\b/u

export const hasAccessContext = (value: string) => STRONG.some((phrase) => phrase.test(value))

function trailingWords(value: string): string[] {
  return value
    .trimEnd()
    .replace(/[:#=.-]$/u, '')
    .trimEnd()
    .split(/\s+/u)
}

export function transactionNumber(before: string): boolean {
  const words = trailingWords(before)
  const last = words.at(-1) ?? ''

  return TRANSACTION.has(last) || (NUMBER_LABEL.has(last) && TRANSACTION.has(words.at(-2) ?? ''))
}

export function hasNumberUnit(after: string): boolean {
  const unit = after.trimStart().split(/[^a-z%]/u, 1)[0] ?? ''

  return unit === '%' || TIME.test(unit) || OTHER_UNIT.test(unit)
}

export function useToEnter(before: string, after: string): boolean {
  const words = trailingWords(before)
  const last = words.at(-1) ?? ''
  const action = ARTICLES.has(last) ? (words.at(-2) ?? '') : last

  return ACTIONS.has(action) && USE_AFTER.some((phrase) => phrase.test(after.trimStart()))
}

export function adjacentAccessContext(value: string, side: 'before' | 'after'): boolean {
  return STRONG.some((rule) => {
    const match = rule.exec(value)

    if (!match) return false
    const gap =
      side === 'before' ? value.slice(match.index + match[0].length) : value.slice(0, match.index)
    const words = trailingWords(gap)

    return (
      (words.length === 1 && !words[0]) ||
      (words.length <= 3 && words.every((word) => GAP_WORDS.has(word)))
    )
  })
}

export function shortValidity(text: string): boolean {
  for (const match of text.matchAll(/\b(\d{1,3}) ([a-z]+)\b/gu)) {
    const unit = match[2]!
    const amount = Number(match[1])

    if (
      amount > 0 &&
      amount <= (unit.startsWith('m') ? 30 : 999) &&
      TIME.test(unit) &&
      VALIDITY.test(text.slice(Math.max(0, match.index - 32), match.index))
    )
      return true
  }

  return false
}

const RESERVED = [
  /(?:\b(?:r\$|usd|brl|eur)|[$€£])\s*\d+(?:[.,]\d+)*/gu,
  /\b(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?\b/gu,
  /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/gu,
  /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/gu,
  /\(\d{2,3}\)[ -]?\d{4,5}-\d{4}\b/gu,
  /\b\d{4,5}-\d{4}\b/gu,
]

export function reservedMailNumbers(text: string) {
  const dates = [
    ...text.matchAll(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})\b/gu),
    ...Array.from(text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/gu), (match) => {
      ;[match[1], match[3]] = [match[3]!, match[1]!]

      return match
    }),
  ].filter(([, day, month, year]) => {
    const y = Number(year) + (year?.length === 2 ? 2000 : 0)
    const m = Number(month)
    const d = Number(day)

    return m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate()
  })

  return [...dates, ...RESERVED.flatMap((pattern) => [...text.matchAll(pattern)])]
}
