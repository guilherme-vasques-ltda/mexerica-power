// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Server-side read-only proxies for GitHub and direct Google OAuth credentials (MEP-900).
// Keeps raw provider bearer tokens strictly on the server while supporting read operations.
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import {
  personalGoogleTokenOf,
  personalOwnToken,
  teamCredentialFor,
} from '@/lib/personal-credentials'
import { NAMES } from '@/lib/personal-credentials/exchange'
import { zv } from '@/lib/validate'

import { enforcePersonalConnectionPolicy } from './connection-policy-store'
import { bearerOwner, countConnectorCall } from './connector-usage/count'
import { fetchBoundedReadJson } from './direct-connector-read-http'
import { resolveTeamGithubReadProxyToken } from './direct-connector-team-bindings'
import { githubReadTarget, ruleConnectionId } from './github-account-rules/rules'
import { requireDirectGoogleOAuth } from './google-direct-oauth'
import { ownerClaims } from './personal-owner-access'

import type { GetDirectConnectorCredentialAccess } from './direct-connector-team-bindings'
import type { Hono } from 'hono'

const GITHUB_API_ORIGIN = 'https://api.github.com'

const GOOGLE_READ_BASES = {
  gmail: 'https://gmail.googleapis.com/gmail/v1/',
  'google-drive': 'https://www.googleapis.com/drive/v3/',
  'google-calendar': 'https://www.googleapis.com/calendar/v3/',
} as const

type GoogleReadProvider = keyof typeof GOOGLE_READ_BASES

const FORBIDDEN_PATH_TOKENS = /(?:[\0\s\\@#]|:\/\/|\/\/|\.\.|%00|%0a|%0d|%2e|%2f|%5c)/iu

const SAFE_GH_ID = /^[A-Za-z0-9_.-]+$/u
const SAFE_GH_SEG = /^[A-Za-z0-9_.~!$&'()*+,;=:-]+$/u
const ALLOWED_USER_SUBPATHS = new Set(['repos', 'orgs', 'installations'])
const ALLOWED_SEARCH_SCOPES = new Set([
  'code',
  'commits',
  'issues',
  'labels',
  'repositories',
  'topics',
  'users',
])

const isSafeGithubId = (value: string | undefined): value is string =>
  typeof value === 'string' && SAFE_GH_ID.test(value)

const GITHUB_READ_MATCHERS: Record<
  string,
  (segs: string[]) => { repo?: { owner: string; repo: string } } | null
> = {
  user: (segs) =>
    segs.length === 1 || (segs.length === 2 && ALLOWED_USER_SUBPATHS.has(segs[1] ?? ''))
      ? {}
      : null,
  repos: ([, owner, repo]) =>
    isSafeGithubId(owner) && isSafeGithubId(repo) ? { repo: { owner, repo } } : null,
  orgs: ([, org]) => (isSafeGithubId(org) ? {} : null),
  users: ([, user]) => (isSafeGithubId(user) ? {} : null),
  search: (segs) => (segs.length === 2 && ALLOWED_SEARCH_SCOPES.has(segs[1] ?? '') ? {} : null),
  gists: (segs) =>
    segs.length === 1 || (segs.length === 2 && isSafeGithubId(segs[1])) ? {} : null,
}

function matchAllowedGithubReadPath(
  path: string,
): { repo?: { owner: string; repo: string } } | null {
  const segs = path.split('/')
  const head = segs[0]

  if (!head || !Object.hasOwn(GITHUB_READ_MATCHERS, head)) return null
  if (segs.some((s) => !s || s === '.' || !SAFE_GH_SEG.test(s))) return null

  return GITHUB_READ_MATCHERS[head]?.(segs) ?? null
}

const githubReadSchema = z
  .object({
    path: z.string().min(1).max(2048),
    connectionId: z.string().max(40).optional(),
    installationId: z.number().int().positive().optional(),
    identity: z.enum(['personal', 'team']).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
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
  })

const googleReadSchema = z
  .object({
    provider: z.enum(['gmail', 'google-drive', 'google-calendar']),
    path: z.string().min(1).max(2048),
    connectionId: z.string().max(40).optional(),
  })
  .strict()

function splitSafePathAndQuery(
  rawPath: string,
  errorCode: string,
): { path: string; query: string } {
  const trimmed = rawPath.trim()

  if (!trimmed || FORBIDDEN_PATH_TOKENS.test(trimmed)) {
    throw new AppError(400, errorCode, 'Unsafe or malformed upstream read path')
  }
  const qIndex = trimmed.indexOf('?')
  const pathPart = (qIndex >= 0 ? trimmed.slice(0, qIndex) : trimmed).replace(/^\/+/u, '')
  const queryPart = qIndex >= 0 ? trimmed.slice(qIndex) : ''

  if (!pathPart || queryPart.slice(1).includes('?')) {
    throw new AppError(400, errorCode, 'Unsafe or malformed upstream read path')
  }

  return { path: pathPart, query: queryPart }
}

export function resolveSafeGithubReadUrl(rawPath: string): {
  url: string
  repo?: { owner: string; repo: string }
} {
  const { path, query } = splitSafePathAndQuery(rawPath, 'invalid_github_read_path')
  const matched = matchAllowedGithubReadPath(path)

  if (!matched) {
    throw new AppError(400, 'invalid_github_read_path', 'GitHub read path is not on the allowlist')
  }
  const parsed = new URL(`/${path}${query}`, GITHUB_API_ORIGIN)

  if (parsed.origin !== GITHUB_API_ORIGIN || parsed.pathname.includes('..')) {
    throw new AppError(400, 'invalid_github_read_path', 'GitHub read path escapes api.github.com')
  }

  return { url: parsed.toString(), ...(matched.repo ? { repo: matched.repo } : {}) }
}

export function resolveSafeGoogleReadUrl(provider: GoogleReadProvider, rawPath: string): string {
  const { path, query } = splitSafePathAndQuery(rawPath, 'invalid_google_read_path')
  const baseUrl = GOOGLE_READ_BASES[provider]
  const base = new URL(baseUrl)
  const parsed = new URL(`${path}${query}`, baseUrl)

  if (
    parsed.origin !== base.origin ||
    !parsed.pathname.startsWith(base.pathname) ||
    parsed.pathname.includes('..')
  ) {
    throw new AppError(
      400,
      'invalid_google_read_path',
      `Google read path escapes ${provider} API base`,
    )
  }
  if (
    provider === 'google-drive' &&
    parsed.searchParams.getAll('alt').some((v) => v.trim().toLowerCase() === 'media')
  ) {
    throw new AppError(
      400,
      'invalid_google_read_path',
      'Binary downloads via alt=media are not supported on the Drive read proxy',
    )
  }

  return parsed.toString()
}

const notConnected = (name: string) =>
  new AppError(
    404,
    'personal_credential_not_connected',
    `This member has not connected ${name}, or must reconnect it.`,
  )

function assertExpectedTeam(claimTid: string, expectedTeamId: string | undefined): void {
  if (expectedTeamId && claimTid !== expectedTeamId) {
    throw new AppError(403, 'forbidden', 'This conversation token is not valid for this team')
  }
}

export function registerDirectConnectorReadRoutes(
  routes: Hono,
  deps: { getCredentialAccess: GetDirectConnectorCredentialAccess },
): void {
  routes.post('/github/read', zv('json', githubReadSchema), async (c) => {
    const input = c.req.valid('json')
    const authorization = c.req.header('Authorization') ?? ''
    const { url, repo } = resolveSafeGithubReadUrl(input.path)
    const token =
      input.installationId !== undefined
        ? await resolveTeamGithubReadProxyToken({
            authorization,
            installationId: input.installationId,
            repo,
            getCredentialAccess: deps.getCredentialAccess,
            identity: input.identity,
            expectedTeamId: c.req.param('teamId'),
          })
        : await (async () => {
            const claims = await ownerClaims(authorization, 'github', input.connectionId)

            assertExpectedTeam(claims.tid, c.req.param('teamId'))
            const connectionId =
              (input.connectionId === '' ? undefined : input.connectionId) ??
              (await ruleConnectionId(claims.tid, claims.own, githubReadTarget(url, repo)))
            const personal = await personalOwnToken(claims.own, 'github', connectionId)

            if (!personal) throw notConnected(NAMES.github)

            return personal.token
          })()
    const data = await countConnectorCall(
      { userId: bearerOwner(authorization), origin: 'native', connector: 'github' },
      () =>
        fetchBoundedReadJson(
          url,
          {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'mexerica-backend',
          },
          'github_read_failed',
        ),
    )

    return c.json({ ok: true, data })
  })

  routes.post('/google/read', zv('json', googleReadSchema), async (c) => {
    const input = c.req.valid('json')
    const authorization = c.req.header('Authorization') ?? ''
    const url = resolveSafeGoogleReadUrl(input.provider, input.path)
    const claims = await ownerClaims(authorization, input.provider, input.connectionId)

    assertExpectedTeam(claims.tid, c.req.param('teamId'))
    const credential = await teamCredentialFor(
      claims.own,
      input.provider,
      claims.tid,
      claims.connectionId,
    )

    if (!credential) {
      requireDirectGoogleOAuth()
      throw notConnected(NAMES[input.provider])
    }
    if (credential.composioAccountId) {
      throw new AppError(
        409,
        'personal_credential_via_composio',
        `This member connected through Composio: run tools with POST /teams/:teamId/composio/execute`,
      )
    }
    requireDirectGoogleOAuth()
    await enforcePersonalConnectionPolicy(claims, credential)
    const personal = await personalGoogleTokenOf(credential)

    if (!personal) throw notConnected(NAMES[input.provider])
    const data = await countConnectorCall(
      { userId: claims.own, origin: 'native', connector: input.provider },
      () =>
        fetchBoundedReadJson(
          url,
          { Authorization: `Bearer ${personal.token}`, Accept: 'application/json' },
          'google_read_failed',
        ),
    )

    return c.json({ ok: true, data })
  })
}
