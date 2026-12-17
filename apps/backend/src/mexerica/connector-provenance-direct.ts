// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Server-side provenance adapters for direct Gmail MIME/RFC2822, Linear, GitHub,
// generic external payloads and personal credential token handouts (MEP-900).
import { AppError } from '@/lib/errors'

import {
  appendProvenanceStamp,
  detectProvenanceFormat,
  formatProvenanceStamp,
} from './connector-provenance-format'

import type { ProvenanceFormat, ResolvedProvenance } from './connector-provenance-format'

export type ParsedGmailMime = {
  headers: string
  body: string
  sep: '\r\n\r\n' | '\n\n'
  isHtml: boolean
}

const MIME_HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/u
const SAFE_TRANSFER_ENCODING = /^(?:7bit|8bit|binary)$/iu

export type StampOutcome = {
  args: Record<string, unknown>
  stamped: boolean
  stampedFields?: readonly string[]
  deferValidation?: boolean
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function resolveArgsFormat(args: Record<string, unknown>, text: string): 'text' | 'html' {
  if (typeof args.is_html === 'boolean') return detectProvenanceFormat(args.is_html, text)
  const rawType = typeof args.content_type === 'string' ? args.content_type : args.contentType

  if (typeof rawType === 'string') {
    const lowered = rawType.toLowerCase()

    if (lowered === 'html' || lowered === 'text') return lowered
  }

  return detectProvenanceFormat(undefined, text)
}

export function stampTextField(
  args: Record<string, unknown>,
  key: string,
  provenance: ResolvedProvenance,
  forcedFormat?: ProvenanceFormat,
): StampOutcome | null {
  const value = args[key]

  if (typeof value !== 'string' || !value.trim()) return null
  const format = forcedFormat ?? resolveArgsFormat(args, value)

  return {
    args: { ...args, [key]: appendProvenanceStamp(value, provenance, { format }) },
    stamped: true,
    stampedFields: [key],
  }
}

export function injectField(
  args: Record<string, unknown>,
  key: string,
  provenance: ResolvedProvenance,
  format: ProvenanceFormat,
): StampOutcome {
  return {
    args: { ...args, [key]: appendProvenanceStamp('', provenance, { format }) },
    stamped: true,
    stampedFields: [key],
  }
}

export function stampBodyOrGraph(
  args: Record<string, unknown>,
  provenance: ResolvedProvenance,
): StampOutcome | null {
  const value = args.body

  if (isRecord(value) && typeof value.content === 'string' && value.content.trim()) {
    const ct = typeof value.contentType === 'string' ? value.contentType.toLowerCase() : undefined
    const format = detectProvenanceFormat(
      ct === 'html' || ct === 'text' ? ct : undefined,
      value.content,
    )

    return {
      args: {
        ...args,
        body: { ...value, content: appendProvenanceStamp(value.content, provenance, { format }) },
      },
      stamped: true,
      stampedFields: ['body'],
    }
  }

  return stampTextField(args, 'body', provenance)
}

export type ProvenanceHandoutMetadata =
  | { kind: 'owner_direct'; stamp: null; htmlStamp: null; markdownStamp: null }
  | { kind: 'third_party' | 'automation'; stamp: string; htmlStamp: string; markdownStamp: string }

export function provenanceHandoutMetadata(p: ResolvedProvenance): ProvenanceHandoutMetadata {
  if (p.kind === 'owner_direct') {
    return { kind: 'owner_direct', stamp: null, htmlStamp: null, markdownStamp: null }
  }

  return {
    kind: p.kind,
    stamp: formatProvenanceStamp(p, 'text') ?? '',
    htmlStamp: formatProvenanceStamp(p, 'html') ?? '',
    markdownStamp: formatProvenanceStamp(p, 'markdown') ?? '',
  }
}

function unfoldMimeHeaders(headerBlock: string): string[] {
  const unfolded: string[] = []

  for (const line of headerBlock.split(/\r\n|\n/u)) {
    if (line.includes('\r')) {
      throw new AppError(422, 'invalid_mime_message', 'rawMime contains a bare CR in headers')
    }
    if (/^[ \t]/u.test(line)) {
      const prev = unfolded.at(-1)

      if (prev === undefined) {
        throw new AppError(422, 'invalid_mime_message', 'rawMime starts with a folded header line')
      }
      unfolded[unfolded.length - 1] = `${prev} ${line.trim()}`
    } else {
      unfolded.push(line)
    }
  }

  return unfolded
}

function validateMimeHeader(
  header: string,
  seenSingle: Map<string, number>,
  state: { isHtml: boolean },
): void {
  const colon = header.indexOf(':')

  if (colon <= 0) throw new AppError(422, 'invalid_mime_message', 'Malformed MIME header line')
  const name = header.slice(0, colon).trim().toLowerCase()
  const value = header.slice(colon + 1).trim()

  if (!MIME_HEADER_NAME.test(name)) {
    throw new AppError(422, 'invalid_mime_message', `Invalid MIME header name: ${name}`)
  }
  if (name === 'content-encoding') {
    throw new AppError(422, 'unsupported_mime_encoding', 'Content-Encoding is not allowed')
  }
  if (name === 'content-type' || name === 'content-transfer-encoding') {
    const count = (seenSingle.get(name) ?? 0) + 1

    if (count > 1) {
      throw new AppError(422, 'duplicate_mime_header', `Duplicate ${name} header is not allowed`)
    }
    seenSingle.set(name, count)
  }
  if (name === 'content-type') {
    const mediaType = value.split(';', 1)[0]?.trim().toLowerCase() ?? ''

    if (mediaType !== 'text/plain' && mediaType !== 'text/html') {
      throw new AppError(
        422,
        'unsupported_mime_type',
        'Non-direct rawMime supports text/plain or text/html only; pass structured to/subject/body instead',
      )
    }
    state.isHtml = mediaType === 'text/html'
  }
  if (name === 'content-transfer-encoding' && !SAFE_TRANSFER_ENCODING.test(value)) {
    throw new AppError(
      422,
      'unsupported_mime_encoding',
      'Non-direct rawMime does not allow encoded transfer bodies; pass 7bit/8bit text or structured body',
    )
  }
}

/** Single-pass RFC 5322 MIME validator and parser used for both validation and stamping. */
export function parseStampableGmailMime(rawMime: string): ParsedGmailMime {
  const crlf = rawMime.indexOf('\r\n\r\n')
  const lf = rawMime.indexOf('\n\n')
  const usesCrlf = crlf >= 0 && (lf < 0 || crlf <= lf)
  const sep = usesCrlf ? '\r\n\r\n' : '\n\n'
  const split = usesCrlf ? crlf : lf

  if (split < 0) {
    throw new AppError(422, 'invalid_mime_message', 'rawMime must include a header/body separator')
  }
  const headers = rawMime.slice(0, split)
  const seenSingle = new Map<string, number>()
  const state = { isHtml: false }

  for (const header of unfoldMimeHeaders(headers)) {
    validateMimeHeader(header, seenSingle, state)
  }

  return { headers, body: rawMime.slice(split + sep.length), sep, isHtml: state.isHtml }
}

/** Stamps an already-validated single-pass parsed Gmail MIME message without re-parsing headers. */
export function stampParsedGmailMimeMessage(
  parsed: ParsedGmailMime,
  provenance: ResolvedProvenance,
): string {
  if (provenance.kind === 'owner_direct') return `${parsed.headers}${parsed.sep}${parsed.body}`
  const stamped = appendProvenanceStamp(parsed.body, provenance, {
    format: parsed.isHtml ? 'html' : 'text',
  })
  const framed = parsed.sep === '\r\n\r\n' ? stamped.replace(/\r?\n/gu, '\r\n') : stamped

  return `${parsed.headers}${parsed.sep}${framed}`
}

/** Stamps a raw RFC 2822 / MIME Gmail message server-side using a single validated header parse. */
export function stampDirectGmailMimeMessage(rawMime: string, p: ResolvedProvenance): string {
  if (p.kind === 'owner_direct') return rawMime

  return stampParsedGmailMimeMessage(parseStampableGmailMime(rawMime), p)
}

/** Stamps Linear GraphQL mutation variables (`input.body`, `input.description`, `body`, `description`). */
export function stampLinearMutationVariables(
  variables: Record<string, unknown>,
  provenance: ResolvedProvenance,
): Record<string, unknown> {
  if (provenance.kind === 'owner_direct') return variables
  const next: Record<string, unknown> = { ...variables }
  const stampMd = (value: string) =>
    appendProvenanceStamp(value, provenance, { format: 'markdown' })

  if (typeof next.body === 'string' && next.body.trim()) next.body = stampMd(next.body)
  if (typeof next.description === 'string' && next.description.trim()) {
    next.description = stampMd(next.description)
  }
  if (typeof next.input === 'object' && next.input !== null && !Array.isArray(next.input)) {
    const input = { ...(next.input as Record<string, unknown>) }

    if (typeof input.body === 'string' && input.body.trim()) input.body = stampMd(input.body)
    if (typeof input.description === 'string' && input.description.trim()) {
      input.description = stampMd(input.description)
    }
    next.input = input
  }

  return next
}

/** Stamps GitHub REST/GraphQL issue, PR, comment or review write payloads with Markdown escaping. */
export function stampGitHubWritePayload<T extends Record<string, unknown>>(
  payload: T,
  provenance: ResolvedProvenance,
): T {
  if (provenance.kind === 'owner_direct') return payload
  const body = payload.body

  if (typeof body !== 'string' || !body.trim()) return payload

  return {
    ...payload,
    body: appendProvenanceStamp(body, provenance, { format: 'markdown' }),
  }
}
