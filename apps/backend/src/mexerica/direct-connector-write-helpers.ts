// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Request validation, strict MIME parsing and route helpers for direct write proxies (MEP-900).
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { AppError } from '@/lib/errors'

import { resolveProvenanceForClaims } from './connector-provenance'
import { validateAndStampLinearGraphql } from './linear-graphql-provenance'

import type { ResolvedProvenance } from './connector-provenance'

const cleanHeader = (v: string) => v.replace(/[\r\n]+/gu, ' ').trim()
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/u
const SAFE_TRANSFER_ENCODING = /^(?:7bit|8bit|binary)$/iu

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

function validateMimeHeader(header: string, seenSingle: Map<string, number>): void {
  const colon = header.indexOf(':')

  if (colon <= 0) throw new AppError(422, 'invalid_mime_message', 'Malformed MIME header line')
  const name = header.slice(0, colon).trim().toLowerCase()
  const value = header.slice(colon + 1).trim()

  if (!HEADER_NAME.test(name)) {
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
  }
  if (name === 'content-transfer-encoding' && !SAFE_TRANSFER_ENCODING.test(value)) {
    throw new AppError(
      422,
      'unsupported_mime_encoding',
      'Non-direct rawMime does not allow encoded transfer bodies; pass 7bit/8bit text or structured body',
    )
  }
}

/** Parses all RFC 5322 headers line-by-line (including folded headers) and rejects unsafe MIME. */
export function assertStampableGmailMime(rawMime: string): void {
  const crlf = rawMime.indexOf('\r\n\r\n')
  const lf = rawMime.indexOf('\n\n')
  const split = crlf >= 0 && (lf < 0 || crlf <= lf) ? crlf : lf

  if (split < 0) {
    throw new AppError(422, 'invalid_mime_message', 'rawMime must include a header/body separator')
  }
  const seenSingle = new Map<string, number>()

  for (const header of unfoldMimeHeaders(rawMime.slice(0, split))) {
    validateMimeHeader(header, seenSingle)
  }
}

export function buildRawGmailMime(input: {
  rawMime?: string
  to?: string
  subject?: string
  body?: string
  isHtml?: boolean
}): string {
  if (input.rawMime) return input.rawMime
  if (!input.to || !input.body?.trim()) {
    throw new AppError(400, 'invalid_mail_payload', 'Provide rawMime or both to and non-empty body')
  }
  const contentType = input.isHtml ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8'

  return [
    `To: ${cleanHeader(input.to)}`,
    `Subject: ${cleanHeader(input.subject ?? '')}`,
    'MIME-Version: 1.0',
    `Content-Type: ${contentType}`,
    '',
    input.body.replace(/\r?\n/gu, '\r\n'),
  ].join('\r\n')
}

export const validateLinearMutation = validateAndStampLinearGraphql

export async function resolveConversationHeaderProvenance(
  authorization: string | undefined,
): Promise<ResolvedProvenance | null> {
  const token = authorization?.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : null

  if (!token) return null
  const claims = verifyPreviewMcpToken(token)

  if (!claims) return null

  return resolveProvenanceForClaims(claims)
}

export async function requireDirectConversationTokenHandout(
  providerName: string,
  authorization: string | undefined,
): Promise<void> {
  const provenance = await resolveConversationHeaderProvenance(authorization)

  if (provenance && provenance.kind !== 'owner_direct') {
    throw new AppError(
      403,
      'provenance_stamp_required',
      `Direct ${providerName} bearer tokens with write scope are not handed out in automated or third-party turns; use the server-side write endpoint so provenance is stamped on the server.`,
    )
  }
}

export function githubWriteUrl(input: {
  owner: string
  repo: string
  target: 'issue' | 'issue_comment' | 'pull_request' | 'pull_review' | 'pull_comment'
  number?: number
  method: 'POST' | 'PATCH'
}): string {
  const base = `https://api.github.com/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}`

  if (input.target === 'issue' || input.target === 'pull_request') {
    const segment = input.target === 'issue' ? 'issues' : 'pulls'

    if (input.method === 'PATCH') {
      if (!input.number)
        throw new AppError(400, 'missing_number', `PATCH ${input.target} requires number`)

      return `${base}/${segment}/${String(input.number)}`
    }

    return `${base}/${segment}`
  }
  if (!input.number) throw new AppError(400, 'missing_number', `${input.target} requires number`)
  const num = String(input.number)

  if (input.target === 'issue_comment') {
    return input.method === 'PATCH'
      ? `${base}/issues/comments/${num}`
      : `${base}/issues/${num}/comments`
  }
  if (input.target === 'pull_review') return `${base}/pulls/${num}/reviews`

  return input.method === 'PATCH'
    ? `${base}/pulls/comments/${num}`
    : `${base}/pulls/${num}/comments`
}
