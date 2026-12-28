// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Request validation, single-pass MIME parsing and route helpers for direct write proxies (MEP-900).
import { z } from 'zod'

import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { verifyDashboardPanelToken } from '@/lib/dashboards/panel-principal'
import { AppError } from '@/lib/errors'

import { appendProvenanceStamp, resolveProvenanceForClaims } from './connector-provenance'
import { parseStampableGmailMime, stampParsedGmailMimeMessage } from './connector-provenance-direct'
import { validateAndStampLinearGraphql } from './linear-graphql-provenance'

import type { ResolvedProvenance } from './connector-provenance'
import type { ParsedGmailMime } from './connector-provenance-direct'

export { parseStampableGmailMime, stampParsedGmailMimeMessage }
export type { ParsedGmailMime }

const cleanHeader = (v: string) => v.replace(/[\r\n]+/gu, ' ').trim()
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

export const notConnected = (name: string) =>
  new AppError(
    404,
    'personal_credential_not_connected',
    `This member has not connected ${name}, or must reconnect it.`,
  )

/** A GitHub call names a team installation or a personal connection, never both. */
export function refineGithubIdentity(
  val: { identity?: 'personal' | 'team'; installationId?: number; connectionId?: string },
  ctx: z.RefinementCtx,
) {
  if (val.identity === 'team' && val.installationId === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['installationId'],
      message: 'identity "team" requires installationId',
    })
  }
  if (val.installationId !== undefined && val.connectionId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['connectionId'],
      message: 'installationId and connectionId cannot both be specified',
    })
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

export type TokenHandoutPrincipal = {
  sessionId?: unknown
  conversationAgent?: unknown
  cliToken?: unknown
  agentRun?: unknown
}

const rawHandoutBlocked = (providerName: string) =>
  new AppError(
    403,
    'provenance_stamp_required',
    `Raw ${providerName} bearer tokens with write scope are only issued to direct human sessions; use the server-side proxy endpoints so provenance is enforced on the server for every turn.`,
  )

/** Returns true only for authenticated direct human sessions (never conversation runtimes, panels, CLI tokens, or agent runs). */
export function isDirectHumanSessionPrincipal(
  authorization: string | undefined,
  principal?: TokenHandoutPrincipal,
): boolean {
  const token = authorization?.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : null

  if (token && (verifyPreviewMcpToken(token) || verifyDashboardPanelToken(token))) return false
  if (!principal) return true

  return (
    typeof principal.sessionId === 'string' &&
    principal.sessionId.length > 0 &&
    !principal.conversationAgent &&
    !principal.cliToken &&
    !principal.agentRun
  )
}

/**
 * Never hand out raw write-scoped provider bearers to conversation runtimes, dashboard
 * panels, CLI tokens, or agent runs — only authenticated direct human sessions (MEP-900).
 */
export function requireDirectConversationTokenHandout(
  providerName: string,
  authorization: string | undefined,
  principal?: TokenHandoutPrincipal,
): Promise<void> {
  if (!isDirectHumanSessionPrincipal(authorization, principal)) {
    throw rawHandoutBlocked(providerName)
  }

  return Promise.resolve()
}

export type GitHubWriteTarget =
  'issue' | 'issue_comment' | 'pull_request' | 'pull_review' | 'pull_comment'

function stampPullReviewComments(
  rawComments: unknown,
  provenance: ResolvedProvenance,
): Record<string, unknown>[] {
  if (!Array.isArray(rawComments)) {
    throw new AppError(400, 'invalid_github_payload', 'pull_review comments must be an array')
  }

  return rawComments.map((entry) => {
    if (!isRecord(entry) || typeof entry.body !== 'string' || !entry.body.trim()) {
      throw new AppError(
        403,
        'provenance_stamp_required',
        'Every pull_review inline comment requires a non-empty body for server provenance stamping',
      )
    }

    return { ...entry, body: appendProvenanceStamp(entry.body, provenance, { format: 'markdown' }) }
  })
}

/** Validates per-operation GitHub write payload schema and stamps body + pull_review inline comments. */
export function enforceGitHubWriteProvenance(
  target: GitHubWriteTarget,
  payload: Record<string, unknown>,
  provenance: ResolvedProvenance,
): Record<string, unknown> {
  if (provenance.kind === 'owner_direct') return payload
  const hasBody = typeof payload.body === 'string' && payload.body.trim().length > 0

  if (target === 'pull_review') {
    const comments =
      payload.comments !== undefined
        ? stampPullReviewComments(payload.comments, provenance)
        : undefined

    if (!hasBody && (!comments || comments.length === 0)) {
      throw new AppError(
        403,
        'provenance_stamp_required',
        'GitHub pull_review writes in a non-direct turn require a non-empty body or inline comments for server provenance stamping',
      )
    }
    const stampedBody = appendProvenanceStamp(hasBody ? (payload.body as string) : '', provenance, {
      format: 'markdown',
    })

    return { ...payload, body: stampedBody, ...(comments ? { comments } : {}) }
  }
  if (!hasBody) {
    throw new AppError(
      403,
      'provenance_stamp_required',
      'GitHub writes in a non-direct turn require a non-empty body for server provenance stamping',
    )
  }

  return {
    ...payload,
    body: appendProvenanceStamp(payload.body as string, provenance, { format: 'markdown' }),
  }
}

export function githubWriteUrl(input: {
  owner: string
  repo: string
  target: GitHubWriteTarget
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

const GITHUB_READ_ONLY_DOWNSCOPED_PERMS = new Set([
  'metadata',
  'issues',
  'pull_requests',
  'actions',
  'checks',
  'statuses',
  'commit_statuses',
  'deployments',
  'environments',
  'packages',
  'pages',
  'repository_projects',
  'organization_projects',
  'members',
  'vulnerability_alerts',
  'secret_scanning_alerts',
  'security_events',
])

/**
 * Intersects an installation's granted permissions with the safe runtime subset:
 * keeps `contents` (write if granted and not readOnly, else read) for git clone/push and
 * downgrades all other allowed scopes to `read` (never `issues: write` or `pull_requests: write`).
 */
export function intersectGithubDownscopedPermissions(
  granted: Record<string, string> | undefined,
  options?: { readOnly?: boolean },
): Record<string, string> {
  const out: Record<string, string> = {}

  for (const [key, level] of Object.entries(granted ?? {})) {
    if (level !== 'read' && level !== 'write' && level !== 'admin') continue
    if (key === 'contents') {
      out.contents = !options?.readOnly && level === 'write' ? 'write' : 'read'
      continue
    }
    if (GITHUB_READ_ONLY_DOWNSCOPED_PERMS.has(key)) out[key] = 'read'
  }

  return out
}
