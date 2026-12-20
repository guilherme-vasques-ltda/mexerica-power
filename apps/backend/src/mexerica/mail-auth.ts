import { redactTokenShapesSync } from '@/lib/secrets/scan'

import {
  boundToAccess,
  hasAccessContext,
  reservedMailNumbers,
  shortValidity,
  temporaryPasswordTokens,
} from './mail-auth-context'
import { CODE_PROTECTED, LINK_PROTECTED, OMITTED } from './mail-budget'

type Span = { start: number; end: number }
type Candidate = Span & { value: string; numeric: boolean }
type CharacterMap = { text: string; starts?: number[]; ends?: number[] }

const MARKERS = /\[(?:código protegido|link protegido|conteúdo omitido|REDACTED:[\w-]+)\]/gu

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

      if (
        pending &&
        pending.digits + token.length <= 8 &&
        gap > 0 &&
        gap <= 8 &&
        /^[ \n-]+$/u.test(text.slice(pending.end, start))
      ) {
        pending.end = end
        pending.digits += token.length
      } else {
        flush()
        pending = { start, end, digits: token.length }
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

function reserved(text: string): Span[] {
  return [...reservedMailNumbers(text), ...text.matchAll(MARKERS)]
    .map((match) => ({ start: match.index, end: match.index + match[0].length }))
    .sort((a, b) => a.start - b.start)
}

function available(text: string, items: Candidate[]): Candidate[] {
  const keep = reserved(text)
  let range = 0

  return items.filter(({ start, end }) => {
    while ((keep[range]?.end ?? Infinity) <= start) range++

    return (keep[range]?.start ?? Infinity) >= end
  })
}

function redactSpans(part: string, spans: Span[]): string {
  const chunks: string[] = []
  let copied = 0

  for (const { start, end } of spans.toSorted((a, b) => a.start - b.start || b.end - a.end)) {
    if (end <= copied) continue
    if (start >= copied) chunks.push(scanFreeText(part.slice(copied, start)), CODE_PROTECTED)
    copied = end
  }
  chunks.push(scanFreeText(part.slice(copied)))

  return chunks.join('')
}

function* passwordCopies(text: string, passwords: ReadonlySet<string>): Generator<Span> {
  if (passwords.size === 0) return
  for (const match of text.matchAll(/\S+/gu)) {
    const token = match[0]
    let size = token.length

    // Match the exact original spelling. A separator after a copy belongs to the prose.
    while (size >= Math.max(6, token.length - 4)) {
      if (passwords.has(token.slice(0, size))) {
        yield { start: match.index, end: match.index + size }
        break
      }
      if (!/[.,;:!?)\]}]/u.test(token[size - 1] ?? '')) break
      size--
    }
  }
}

export function mailAuthentication(
  parts: readonly string[],
  subjects: readonly string[],
  automated: boolean,
  htmlParts: ReadonlySet<string>,
) {
  const subjectAuth = subjects.some((subject) => hasAccessContext(folded(subject)))
  const fields = new Map([...new Set(parts)].map((part) => [part, view(part)] as const))
  const readings = [...fields.values()]
  const messageAuth = subjectAuth || readings.some(({ text }) => hasAccessContext(text))
  const shortLived = automated && readings.some(({ text }) => shortValidity(text))
  const codes = new Set<string>()
  const passwords = new Set<string>()
  const indexed = new Map<string, Candidate[]>()
  const labeledPasswords = new Map<string, Span[]>()

  for (const [part, reading] of fields) {
    const items = candidates(reading.text)
    const context = { subjectAuth, messageAuth, shortLived, html: htmlParts.has(part) }

    indexed.set(part, items)
    for (const code of available(reading.text, items)) {
      if (boundToAccess(reading.text, code, context)) codes.add(code.value)
    }
    const direct = [...temporaryPasswordTokens(part)]

    if (direct.length) labeledPasswords.set(part, direct)
    for (const password of direct) passwords.add(password.value)
  }

  return {
    messageAuth,
    contains(value: string) {
      if (codes.size === 0 && passwords.size === 0) return false
      const text = folded(value)

      return (
        !passwordCopies(value, passwords).next().done ||
        candidates(text).some((item) => codes.has(item.value))
      )
    },
    redact(part: string): string {
      const reading = fields.get(part)

      if (!reading) return part
      const spans = (indexed.get(part) ?? [])
        .filter(({ value }) => codes.has(value))
        .map(({ start, end }) => ({
          start: reading.starts?.[start] ?? start,
          end: reading.ends?.[end - 1] ?? end,
        }))

      spans.push(...(labeledPasswords.get(part) ?? []), ...passwordCopies(part, passwords))

      return redactSpans(part, spans)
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
