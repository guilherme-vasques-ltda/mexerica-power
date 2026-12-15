import { redactTokenShapesSync } from '@/lib/secrets/scan'

import {
  adjacentAccessContext,
  hasAccessContext,
  hasNumberUnit,
  reservedMailNumbers,
  shortValidity,
  transactionNumber,
  useToEnter,
} from './mail-auth-context'
import { CODE_PROTECTED, LINK_PROTECTED, OMITTED } from './mail-budget'

type Span = { start: number; end: number }
type Candidate = Span & { value: string; numeric: boolean }
type CharacterMap = { text: string; starts?: number[]; ends?: number[] }

const WEAK = /\b(?:seu codigo|your code)\b/u
const MARKERS = /\[(?:código protegido|link protegido|conteúdo omitido|REDACTED:[\w-]+)\]/gu
const ZIP = /^\d{5}-\d{3}$/u

export function normalizeMailText(text: string): string {
  return text
    .replace(/\r\n?/gu, '\n')
    .replace(/[\u2028\u2029]/gu, '\n')
    .replace(/[\p{Cf}\p{Cc}]/gu, (char) => (char === '\n' || char === '\t' ? char : ''))
    .replace(/[^\S\n]+/gu, ' ')
}

function folded(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[‐‑‒–−]/gu, '-')
    .toLowerCase()
}

function view(value: string): CharacterMap {
  if (!/[^ -~\n]/u.test(value)) return { text: value.toLowerCase() }
  const chunks: string[] = []
  const starts: number[] = []
  const ends: number[] = []

  for (const match of value.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    const start = match.index
    const end = start + match[0].length
    const letters = folded(match[0])

    chunks.push(letters)
    const until = starts.length + letters.length

    while (starts.length < until) {
      starts.push(start)
      ends.push(end)
    }
  }

  return { text: chunks.join(''), starts, ends }
}

function context(text: string, { start, end }: Span) {
  const before = text.slice(Math.max(0, start - 64), start)
  const after = text.slice(end, end + 64)

  return {
    before: before.slice(
      Math.max(
        before.lastIndexOf('.'),
        before.lastIndexOf('!'),
        before.lastIndexOf('?'),
        before.lastIndexOf(';'),
        before.lastIndexOf('\n'),
      ) + 1,
    ),
    after: after.split(/[.!?;\n]/u, 1)[0]!,
    boundaryBefore: start <= 64 || before.includes('\n'),
    boundaryAfter: end + 64 >= text.length || after.includes('\n'),
  }
}

function candidates(text: string): Candidate[] {
  const found: Candidate[] = []
  let pending: (Span & { digits: number }) | undefined
  const flush = () => {
    if (!pending) return
    const written = text.slice(pending.start, pending.end)
    const value = written.replace(/[ \n-]/gu, '')

    if (value.length >= 4 && value.length <= 8)
      found.push({ start: pending.start, end: pending.end, value, numeric: true })
    pending = undefined
  }

  for (const match of text.matchAll(/[\p{L}\p{N}_]+/gu)) {
    const start = match.index
    const token = match[0]
    const end = start + token.length

    if (/^\d+$/u.test(token)) {
      const gap = pending ? start - pending.end : 0
      const join =
        pending &&
        pending.digits + token.length <= 8 &&
        gap > 0 &&
        gap <= 8 &&
        /^[ \n-]+$/u.test(text.slice(pending.end, start))

      if (!join) {
        flush()
        pending = { start, end, digits: token.length }
      } else {
        pending!.end = end
        pending!.digits += token.length
      }
      continue
    }
    flush()
    if (/^[a-z\d]{5,10}$/u.test(token) && /[a-z]/u.test(token) && /\d/u.test(token)) {
      found.push({ start, end, value: token, numeric: false })
    }
  }
  flush()

  return found
}

function boundToAccess(
  candidate: Candidate,
  { text }: CharacterMap,
  subjectAuth: boolean,
  shortLived: boolean,
): boolean {
  const { before, after, boundaryBefore, boundaryAfter } = context(text, candidate)
  const { start, end, numeric } = candidate

  if (
    transactionNumber(before) ||
    hasNumberUnit(after) ||
    text[start - 1] === '_' ||
    text[end] === '_'
  )
    return false
  if (!numeric)
    return adjacentAccessContext(before, 'before') || adjacentAccessContext(after, 'after')
  if (
    adjacentAccessContext(before, 'before') ||
    adjacentAccessContext(after, 'after') ||
    useToEnter(before, after)
  )
    return true
  if (ZIP.test(text.slice(start, end))) return false
  if (hasAccessContext(before) || hasAccessContext(after)) return true
  if (shortLived && (WEAK.test(before) || WEAK.test(after))) return true

  return (
    subjectAuth &&
    boundaryBefore &&
    boundaryAfter &&
    /^[\s|:=-]*$/u.test(
      text
        .slice(Math.max(0, start - 64), start)
        .split('\n')
        .at(-1)!,
    ) &&
    /^[\s|:=-]*$/u.test(text.slice(end, end + 64).split('\n', 1)[0]!)
  )
}

function reserved(text: string): Span[] {
  return [...reservedMailNumbers(text), ...text.matchAll(MARKERS)]
    .map((match) => ({ start: match.index, end: match.index + match[0].length }))
    .sort((a, b) => a.start - b.start)
}

function available(text: string, items: Candidate[]): Candidate[] {
  const keep = reserved(text)
  let range = 0

  return items.filter(({ start, end }) => {
    while (keep[range] && keep[range]!.end <= start) range++

    return keep[range] === undefined || keep[range]!.start >= end
  })
}

export function mailAuthentication(
  parts: readonly string[],
  subjects: readonly string[],
  automated: boolean,
) {
  const subjectAuth = subjects.some((subject) => hasAccessContext(folded(subject)))
  const shortLived = automated && parts.some((part) => shortValidity(folded(part)))
  const fields = new Map<string, { view: CharacterMap; codes: Candidate[] }>()
  const protectedValues = new Set<string>()

  for (const part of parts) {
    if (fields.has(part)) continue
    const reading = view(part)
    const codes = candidates(reading.text)

    fields.set(part, { view: reading, codes })
    for (const code of available(reading.text, codes)) {
      if (boundToAccess(code, reading, subjectAuth, shortLived)) protectedValues.add(code.value)
    }
  }

  return {
    contains(value: string) {
      return (
        protectedValues.size > 0 &&
        candidates(folded(value)).some((item) => protectedValues.has(item.value))
      )
    },
    redact(part: string): string {
      const field = fields.get(part)

      if (!field) return part
      const { starts, ends } = field.view
      const chunks: string[] = []
      let copied = 0

      for (const { value, start, end } of field.codes) {
        if (!protectedValues.has(value)) continue
        chunks.push(scanFreeText(part.slice(copied, starts?.[start] ?? start)), CODE_PROTECTED)
        copied = ends?.[end - 1] ?? end
      }
      chunks.push(scanFreeText(part.slice(copied)))

      return chunks.join('')
    },
  }
}

function scanFreeText(value: string): string {
  if (value === CODE_PROTECTED || value === LINK_PROTECTED || value === OMITTED) return value
  const chunks: string[] = []
  let copied = 0

  for (const marker of value.matchAll(MARKERS)) {
    chunks.push(redactTokenShapesSync(value.slice(copied, marker.index)), marker[0])
    copied = marker.index + marker[0].length
  }
  chunks.push(redactTokenShapesSync(value.slice(copied)))

  return chunks.join('')
}

export function automatedMail(
  sender: string,
  headers: readonly { name: string; value: string }[],
  parts: readonly string[],
): boolean {
  const address =
    /(?:^|[<\s])([\w.+-]{1,80})@/u.exec(folded(sender))?.[1]?.replace(/[._-]/gu, '') ?? ''
  const strong =
    /^(?:noreply|donotreply|mailerdaemon)(?:\+.*)?$/u.test(address) ||
    headers.some(({ name, value }) => {
      const key = name.toLowerCase()
      const normalized = value.trim().toLowerCase()

      return (
        Boolean(normalized) &&
        ((key === 'auto-submitted' && normalized !== 'no') ||
          key === 'list-id' ||
          key === 'list-unsubscribe' ||
          (key === 'precedence' && /^(?:bulk|list)$/u.test(normalized)))
      )
    })

  if (strong) return true
  const notifications = /^(?:notifications?|notificacoes|alerts?|avisos?|automated)$/u.test(address)
  const optOut = parts.some((part) =>
    /\b(?:unsubscribe|descadastr[a-z]*|cancelar inscricao)\b/u.test(folded(part)),
  )
  const notice = parts.some((part) =>
    /\b(?:automatic(?:ally)? (?:generated|message)|automated (?:mail|message)|mensagem automatica|gerad[ao] automaticamente)\b/u.test(
      folded(part),
    ),
  )

  return Number(notifications) + Number(optOut) + Number(notice) >= 2
}
