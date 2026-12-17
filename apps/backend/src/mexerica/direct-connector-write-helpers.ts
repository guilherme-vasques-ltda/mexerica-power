// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Pure request validation and payload helpers for direct server-side write proxies (MEP-900).
import { AppError } from '@/lib/errors'

import { stampLinearMutationVariables } from './connector-provenance'

import type { ResolvedProvenance } from './connector-provenance'

const STAMPABLE_LINEAR_MUTATIONS = new Set([
  'commentCreate',
  'commentUpdate',
  'issueCreate',
  'issueUpdate',
  'documentCreate',
  'documentUpdate',
])
const LINEAR_MUTATION_HEAD = /\bmutation\b/gu
const FIELD_IDENT = /^([A-Za-z_]\w*)(?:\s*:\s*([A-Za-z_]\w*))?/u
const cleanHeader = (v: string) => v.replace(/[\r\n]+/gu, ' ').trim()

const SAFE_TRANSFER_ENCODING = /^(?:7bit|8bit|binary)$/iu
const INLINE_TEXT_LITERAL = /\b(?:body|description)\s*:\s*"/u

export function assertStampableGmailMime(rawMime: string): void {
  const crlf = rawMime.indexOf('\r\n\r\n')
  const lf = rawMime.indexOf('\n\n')
  const split = crlf >= 0 && (lf < 0 || crlf <= lf) ? crlf : lf

  if (split < 0) {
    throw new AppError(422, 'invalid_mime_message', 'rawMime must include a header/body separator')
  }
  const headers = rawMime.slice(0, split)
  const ctMatch = /^content-type:\s*([^;\r\n]+)/imu.exec(headers)
  const contentType = ctMatch?.[1]?.trim().toLowerCase()

  if (contentType && contentType !== 'text/plain' && contentType !== 'text/html') {
    throw new AppError(
      422,
      'unsupported_mime_type',
      'Non-direct rawMime supports text/plain or text/html only; pass structured to/subject/body instead',
    )
  }
  const cteMatch = /^content-transfer-encoding:\s*([^\r\n]+)/imu.exec(headers)
  const encoding = cteMatch?.[1]?.trim()

  if (encoding && !SAFE_TRANSFER_ENCODING.test(encoding)) {
    throw new AppError(
      422,
      'unsupported_mime_encoding',
      'Non-direct rawMime does not allow encoded transfer bodies; pass 7bit/8bit text or structured body',
    )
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

function scanMutationBlock(cleaned: string, braceStart: number): string[] {
  const fields: string[] = []
  let depth = 0
  let paren = 0

  for (let i = braceStart; i < cleaned.length; i += 1) {
    const ch = cleaned[i]

    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) break
    } else if (ch === '(') paren += 1
    else if (ch === ')') paren = Math.max(0, paren - 1)
    else if (depth === 1 && paren === 0) {
      const m = FIELD_IDENT.exec(cleaned.slice(i))

      if (m) {
        fields.push(m[2] ?? m[1] ?? '')
        i += m[0].length - 1
      }
    }
  }

  return fields.filter(Boolean)
}

export function extractMutationRootFields(doc: string): string[] {
  const fields: string[] = []
  const cleaned = doc.replace(/#[^\n]*/gu, '').replace(/"(?:\\.|[^"\\])*"/gu, '""')

  for (const match of cleaned.matchAll(LINEAR_MUTATION_HEAD)) {
    const braceStart = cleaned.indexOf('{', match.index)

    if (braceStart < 0) return []
    fields.push(...scanMutationBlock(cleaned, braceStart))
  }

  return fields
}

const hasNonEmptyText = (v: unknown) => typeof v === 'string' && v.trim().length > 0

function hasBoundLinearText(strippedQuery: string, variables: Record<string, unknown>): boolean {
  if (hasNonEmptyText(variables.body) && /\$body\b/u.test(strippedQuery)) return true
  if (hasNonEmptyText(variables.description) && /\$description\b/u.test(strippedQuery)) return true
  const nested = variables.input

  if (typeof nested === 'object' && nested !== null && !Array.isArray(nested)) {
    const rec = nested as Record<string, unknown>

    return (
      (hasNonEmptyText(rec.body) || hasNonEmptyText(rec.description)) &&
      /\$input\b/u.test(strippedQuery)
    )
  }

  return false
}

export function validateLinearMutation(
  query: string,
  variables: Record<string, unknown>,
  provenance: ResolvedProvenance,
): Record<string, unknown> {
  const stripped = query.replace(/#[^\n]*/gu, '')

  if (provenance.kind === 'owner_direct' || !/\bmutation\b/u.test(stripped)) return variables
  const rootFields = extractMutationRootFields(stripped)

  if (rootFields.length === 0 || !rootFields.every((f) => STAMPABLE_LINEAR_MUTATIONS.has(f))) {
    throw new AppError(
      403,
      'provenance_stamp_required',
      'Only stampable Linear issue/comment/document mutations can run in a non-direct turn',
    )
  }
  if (INLINE_TEXT_LITERAL.test(stripped) || !hasBoundLinearText(stripped, variables)) {
    throw new AppError(
      403,
      'provenance_stamp_required',
      'Linear mutations in a non-direct turn must pass body or description via bound variables for server provenance stamping',
    )
  }

  return stampLinearMutationVariables(variables, provenance)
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
