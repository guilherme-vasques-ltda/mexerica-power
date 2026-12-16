const STRONG = [
  /\bcodigo (?:de |para )?(?:verificacao|confirmacao|acesso|seguranca|autenticacao|login|entrar)\b/u,
  /\b(?:senha (?:temporaria|de uso unico)|seguranca (?:de|do) (?:login|acesso))\b/u,
  /\b(?:verification|confirmation|security|access|authentication) (?:code|passcode)\b/u,
  /\b(?:sign[ -]?in|log[ -]?in) (?:code|passcode|security)\b/u,
  /\bone[ -]time (?:pass[ -]?code|password|code|pin)\b/u,
  /\btemporary password\b/u,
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
const WEAK = /\b(?:seu codigo|your code)\b/u
const TEMP_PASSWORD = /\b(?:senha tempor[áa]ria|temporary password|one[ -]time password)\b/giu
const PASSWORD_SEPARATOR = /^(?:[:=]|(?:is|[ée])(?=[\s:=]|$)\s*[:=]?)/iu
const GAP_WORDS = new Set(['is', 'e', 'your', 'seu', 'o', 'the'])
const TIME = /^(?:segundos?|seconds?|secs?|minutos?|minutes?|mins?)$/u
const OTHER_UNIT = /^(?:horas?|hours?|dias?|days?|reais|dollars?|euros?)$/u
const VALIDITY = /\b(?:valid[oa]?|vence|expir[ae][a-z]*|validade)\b/u

export const hasAccessContext = (value: string) => STRONG.some((phrase) => phrase.test(value))

function trailingWords(value: string): string[] {
  return value
    .trim()
    .replace(/[:#=.-]$/u, '')
    .trimEnd()
    .split(/\s+/u)
    .filter(Boolean)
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

function adjacentLabel(rule: RegExp, value: string, side: 'before' | 'after'): boolean {
  const match = rule.exec(value)

  if (!match) return false
  const gap =
    side === 'before' ? value.slice(match.index + match[0].length) : value.slice(0, match.index)
  const words = trailingWords(gap)

  return words.length <= 3 && words.every((word) => GAP_WORDS.has(word))
}

export const adjacentAccessContext = (value: string, side: 'before' | 'after') =>
  STRONG.some((rule) => adjacentLabel(rule, value, side))

export const adjacentWeakContext = (value: string, side: 'before' | 'after') =>
  adjacentLabel(WEAK, value, side)

function credentialShape(value: string): boolean {
  const token = value.replace(/[.,;:]$/u, '')

  return (
    /^\S{6}/u.test(value) &&
    (/[\p{N}\p{P}\p{S}]/u.test(token) || (/\p{Lu}/u.test(token) && /\p{Ll}/u.test(token)))
  )
}

export function* temporaryPasswordTokens(text: string) {
  for (const label of text.matchAll(TEMP_PASSWORD)) {
    const end = label.index + label[0].length
    const window = text.slice(end, end + 96)
    const suffix = window.trimStart()
    const separator = PASSWORD_SEPARATOR.exec(suffix)?.[0]

    if (!separator) continue
    const next = suffix.slice(separator.length).trimStart()
    const value = /^\S{1,32}(?!\S)/u.exec(next)?.[0]

    if (!value || next.startsWith('[código protegido]') || !credentialShape(value)) continue
    // The bounded slice must include the token's real end.
    const start = end + window.length - next.length

    if (start + value.length === end + 96 && /\S/u.test(text[start + value.length] ?? '')) continue
    yield { start, end: start + value.length, value }
  }
}

type CodeContext = {
  subjectAuth: boolean
  messageAuth: boolean
  shortLived: boolean
  html: boolean
}

function isolatedCode(text: string, start: number, end: number): boolean {
  const before = text.slice(Math.max(0, start - 64), start)
  const after = text.slice(end, end + 64)

  return (
    (start <= 64 || before.includes('\n')) &&
    (end + 64 >= text.length || after.includes('\n')) &&
    /^[\s|:=-]*$/u.test(before.split('\n').at(-1) ?? '') &&
    /^[\s|:=-]*$/u.test(after.split('\n', 1)[0] ?? '')
  )
}

function precedingBlockHasAccess(text: string, start: number): boolean {
  const before = text.slice(Math.max(0, start - 256), start)
  const boundary = before.lastIndexOf('\n')

  if (boundary < 0) return false
  const previous = before.slice(0, boundary).trimEnd().split('\n').at(-1) ?? ''

  return hasAccessContext(previous)
}

function locallyLabeledCode(before: string, after: string, messageAuth: boolean): boolean {
  if (adjacentAccessContext(before, 'before') || adjacentAccessContext(after, 'after')) return true

  return (
    messageAuth && (adjacentWeakContext(before, 'before') || adjacentWeakContext(after, 'after'))
  )
}

export function boundToAccess(
  text: string,
  { start, end, numeric }: { start: number; end: number; numeric: boolean },
  context: CodeContext,
): boolean {
  const before =
    text
      .slice(Math.max(0, start - 64), start)
      .replace(/\b(n|no|nr|num)\.(?=[ :#=-]*$)/u, '$1')
      .split(/[.!?;\n]/u)
      .at(-1) ?? ''
  const after = text.slice(end, end + 64).split(/[.!?;\n]/u, 1)[0] ?? ''

  if (transactionNumber(before) || hasNumberUnit(after)) return false
  if (locallyLabeledCode(before, after, context.messageAuth)) return true
  if (!numeric) return false
  if (useToEnter(before, after)) return true
  if (/^\d{5}-\d{3}$/u.test(text.slice(start, end))) return false
  if (context.subjectAuth) return true
  const surrounding = [before, after]

  if (surrounding.some(hasAccessContext)) return true
  if (context.shortLived && surrounding.some((clause) => WEAK.test(clause))) return true

  return context.html && isolatedCode(text, start, end) && precedingBlockHasAccess(text, start)
}

export function shortValidity(text: string): boolean {
  for (const match of text.matchAll(/\b(\d{1,3}) ([a-z]+)\b/gu)) {
    const unit = match[2] ?? ''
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
      ;[match[1], match[3]] = [match[3] ?? '', match[1] ?? '']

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
