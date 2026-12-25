// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Server-side write proxies for direct Gmail OAuth, Linear and GitHub personal credentials (MEP-900).
// Every non-direct write is stamped deterministically on the server before calling the provider API.
import { Hono } from 'hono'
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
import { countConnectorCall } from './connector-usage/count'
import { assertLegacyLinearProxyClosed, assertLegacyPersonalLinearClosed } from './linear/links'
import { resolveProvenanceForClaims } from './connector-provenance'
import { registerDirectConnectorReadRoutes } from './direct-connector-read-routes'
import { assertDirectGmailReply } from './gmail-reply-source'
import {
  resolveTeamGithubProxyToken,
  resolveTeamLinearProxyToken,
} from './direct-connector-team-bindings'
import { forwardJson } from './direct-connector-write-http'
import {
  buildRawGmailMime,
  enforceGitHubWriteProvenance,
  githubWriteUrl,
  parseStampableGmailMime,
  stampParsedGmailMimeMessage,
  validateLinearMutation,
} from './direct-connector-write-helpers'
import { ruleConnectionId } from './github-account-rules/rules'
import { requireDirectGoogleOAuth } from './google-direct-oauth'
import { ownerClaims } from './personal-owner-access'

import type { GetDirectConnectorCredentialAccess } from './direct-connector-team-bindings'

const SAFE_SEGMENT = /^[A-Za-z0-9_.-]{1,100}$/u
/** A GitHub owner or repository name: never `.` or `..`, which the URL would resolve away. */
const GITHUB_SEGMENT = /^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/u

const notConnected = (name: string) =>
  new AppError(
    404,
    'personal_credential_not_connected',
    `This member has not connected ${name}, or must reconnect it.`,
  )

const gmailSendSchema = z
  .object({
    rawMime: z.string().min(1).max(200_000).optional(),
    to: z.string().min(1).max(320).optional(),
    subject: z.string().max(500).optional(),
    body: z.string().max(100_000).optional(),
    isHtml: z.boolean().optional(),
    threadId: z.string().max(128).optional(),
    connectionId: z.string().max(40).optional(),
  })
  .strict()

const linearGraphqlSchema = z
  .object({
    query: z.string().min(1).max(100_000),
    variables: z.record(z.string(), z.unknown()).default({}),
    operationName: z.string().max(128).optional(),
    connectionId: z.string().max(40).optional(),
    bindingId: z.string().max(40).optional(),
    identity: z.enum(['personal', 'team']).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.identity === 'team' && !val.bindingId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['bindingId'],
        message: 'identity "team" requires bindingId',
      })
    }
    if (val.bindingId && val.connectionId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['connectionId'],
        message: 'bindingId and connectionId cannot both be specified',
      })
    }
  })

const githubWriteSchema = z
  .object({
    owner: z.string().regex(GITHUB_SEGMENT),
    repo: z.string().regex(GITHUB_SEGMENT),
    target: z.enum(['issue', 'issue_comment', 'pull_request', 'pull_review', 'pull_comment']),
    number: z.number().int().positive().optional(),
    method: z.enum(['POST', 'PATCH']).default('POST'),
    payload: z.record(z.string(), z.unknown()),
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

export function createDirectConnectorWriteRoutes(deps: {
  getCredentialAccess: GetDirectConnectorCredentialAccess
}): Hono {
  const routes = new Hono()

  routes.post('/gmail/send', zv('json', gmailSendSchema), async (c) => {
    const input = c.req.valid('json')
    const claims = await ownerClaims(
      c.req.header('Authorization') ?? '',
      'gmail',
      input.connectionId,
      ['send'],
    )
    const credential = await teamCredentialFor(claims.own, 'gmail', claims.tid, claims.connectionId)

    if (!credential) requireDirectGoogleOAuth()
    if (credential?.composioAccountId) {
      throw new AppError(
        409,
        'personal_credential_via_composio',
        'This member connected through Composio: run its tools with POST /teams/:teamId/composio/execute',
      )
    }
    if (credential) await enforcePersonalConnectionPolicy(claims, credential)
    const personal = credential && (await personalGoogleTokenOf(credential))

    if (!personal) throw notConnected(NAMES.gmail)
    const provenance = await resolveProvenanceForClaims(claims)
    const rawMime = buildRawGmailMime(input)

    if (provenance.kind !== 'owner_direct') await assertDirectGmailReply(personal.token, input)

    const stampedMime =
      provenance.kind === 'owner_direct'
        ? rawMime
        : stampParsedGmailMimeMessage(parseStampableGmailMime(rawMime), provenance)
    const encoded = Buffer.from(stampedMime, 'utf8').toString('base64url')
    const { data } = await countConnectorCall(
      { userId: claims.own, origin: 'native', connector: 'gmail' },
      () =>
        forwardJson(
          'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${personal.token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              raw: encoded,
              ...(input.threadId ? { threadId: input.threadId } : {}),
            }),
          },
          'gmail_send_failed',
        ),
    )

    return c.json({ ok: true, data })
  })

  routes.post('/linear/graphql', zv('json', linearGraphqlSchema), async (c) => {
    const input = c.req.valid('json')
    const authorization = c.req.header('Authorization') ?? ''

    if (input.bindingId) assertLegacyLinearProxyClosed()
    const resolved = input.bindingId
      ? await resolveTeamLinearProxyToken({
          authorization,
          bindingId: input.bindingId,
          getCredentialAccess: deps.getCredentialAccess,
          identity: input.identity,
          expectedTeamId: c.req.param('teamId'),
        })
      : await (async () => {
          const claims = await ownerClaims(authorization, 'linear', input.connectionId)

          await assertLegacyPersonalLinearClosed(claims.own)
          const personal = await personalOwnToken(claims.own, 'linear', input.connectionId)

          if (!personal) throw notConnected(NAMES.linear)

          return { claims, token: personal.token }
        })()
    const provenance = await resolveProvenanceForClaims(resolved.claims)
    const variables = validateLinearMutation(
      input.query,
      input.variables,
      provenance,
      input.operationName,
    )
    const { data } = await countConnectorCall(
      { userId: resolved.claims.own, origin: 'native', connector: 'linear' },
      () =>
        forwardJson(
          'https://api.linear.app/graphql',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${resolved.token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              query: input.query,
              variables,
              ...(input.operationName ? { operationName: input.operationName } : {}),
            }),
          },
          'linear_graphql_failed',
        ),
    )

    return c.json({ ok: true, data })
  })

  routes.post('/github/write', zv('json', githubWriteSchema), async (c) => {
    const input = c.req.valid('json')
    const authorization = c.req.header('Authorization') ?? ''
    const resolved = input.installationId
      ? await resolveTeamGithubProxyToken({
          authorization,
          installationId: input.installationId,
          owner: input.owner,
          repo: input.repo,
          getCredentialAccess: deps.getCredentialAccess,
          identity: input.identity,
          expectedTeamId: c.req.param('teamId'),
        })
      : await (async () => {
          const claims = await ownerClaims(authorization, 'github', input.connectionId)
          const connectionId =
            (input.connectionId === '' ? undefined : input.connectionId) ??
            (await ruleConnectionId(claims.tid, claims.own, {
              owner: input.owner,
              repo: input.repo,
            }))
          const personal = await personalOwnToken(claims.own, 'github', connectionId)

          if (!personal) throw notConnected(NAMES.github)

          return { claims, token: personal.token }
        })()
    const provenance = await resolveProvenanceForClaims(resolved.claims)
    const payload = enforceGitHubWriteProvenance(input.target, input.payload, provenance)
    const url = githubWriteUrl(input)
    const { data } = await countConnectorCall(
      { userId: resolved.claims.own, origin: 'native', connector: 'github' },
      () =>
        forwardJson(
          url,
          {
            method: input.method,
            headers: {
              Authorization: `Bearer ${resolved.token}`,
              Accept: 'application/vnd.github+json',
              'Content-Type': 'application/json',
              'User-Agent': 'mexerica-backend',
            },
            body: JSON.stringify(payload),
          },
          'github_write_failed',
        ),
    )

    return c.json({ ok: true, data })
  })

  registerDirectConnectorReadRoutes(routes, deps)

  return routes
}
