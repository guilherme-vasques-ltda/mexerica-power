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
import {
  resolveProvenanceForClaims,
  stampDirectGmailMimeMessage,
  stampGitHubWritePayload,
} from './connector-provenance'
import {
  assertStampableGmailMime,
  buildRawGmailMime,
  githubWriteUrl,
  validateLinearMutation,
} from './direct-connector-write-helpers'
import { requireDirectGoogleOAuth } from './google-direct-oauth'
import { ownerClaims } from './personal-owner-access'

const SAFE_SEGMENT = /^[A-Za-z0-9_.-]{1,100}$/u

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
  })
  .strict()

const githubWriteSchema = z
  .object({
    owner: z.string().regex(SAFE_SEGMENT),
    repo: z.string().regex(SAFE_SEGMENT),
    target: z.enum(['issue', 'issue_comment', 'pull_request', 'pull_review', 'pull_comment']),
    number: z.number().int().positive().optional(),
    method: z.enum(['POST', 'PATCH']).default('POST'),
    payload: z.record(z.string(), z.unknown()),
    connectionId: z.string().max(40).optional(),
  })
  .strict()

async function forwardJson(
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
  errorCode: string,
): Promise<{ status: number; data: unknown }> {
  const res = await fetch(url, init)
  const text = await res.text()
  let data: unknown = text

  try {
    data = text ? (JSON.parse(text) as unknown) : null
  } catch {
    // Non-JSON upstream error body preserved as string.
  }
  if (!res.ok) {
    throw new AppError(502, errorCode, `Upstream provider returned ${String(res.status)}`, {
      upstreamStatus: res.status,
      data,
    })
  }

  return { status: res.status, data }
}

export const directConnectorWriteRoutes = new Hono()

directConnectorWriteRoutes.post('/gmail/send', zv('json', gmailSendSchema), async (c) => {
  const input = c.req.valid('json')
  const claims = await ownerClaims(c.req.header('Authorization') ?? '', 'gmail', input.connectionId)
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

  if (provenance.kind !== 'owner_direct') assertStampableGmailMime(rawMime)
  const stampedMime = stampDirectGmailMimeMessage(rawMime, provenance)
  const encoded = Buffer.from(stampedMime, 'utf8').toString('base64url')
  const { data } = await forwardJson(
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
  )

  return c.json({ ok: true, data })
})

directConnectorWriteRoutes.post('/linear/graphql', zv('json', linearGraphqlSchema), async (c) => {
  const input = c.req.valid('json')
  const claims = await ownerClaims(
    c.req.header('Authorization') ?? '',
    'linear',
    input.connectionId,
  )
  const personal = await personalOwnToken(claims.own, 'linear', input.connectionId)

  if (!personal) throw notConnected(NAMES.linear)
  const provenance = await resolveProvenanceForClaims(claims)
  const variables = validateLinearMutation(input.query, input.variables, provenance)
  const { data } = await forwardJson(
    'https://api.linear.app/graphql',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${personal.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: input.query,
        variables,
        ...(input.operationName ? { operationName: input.operationName } : {}),
      }),
    },
    'linear_graphql_failed',
  )

  return c.json({ ok: true, data })
})

directConnectorWriteRoutes.post('/github/write', zv('json', githubWriteSchema), async (c) => {
  const input = c.req.valid('json')
  const claims = await ownerClaims(
    c.req.header('Authorization') ?? '',
    'github',
    input.connectionId,
  )
  const personal = await personalOwnToken(claims.own, 'github', input.connectionId)

  if (!personal) throw notConnected(NAMES.github)
  const provenance = await resolveProvenanceForClaims(claims)
  let payload = input.payload

  if (provenance.kind !== 'owner_direct') {
    if (typeof payload.body !== 'string' || !payload.body.trim()) {
      throw new AppError(
        403,
        'provenance_stamp_required',
        'GitHub writes in a non-direct turn require a non-empty body for server provenance stamping',
      )
    }
    payload = stampGitHubWritePayload(payload, provenance)
  }
  const url = githubWriteUrl(input)
  const { data } = await forwardJson(
    url,
    {
      method: input.method,
      headers: {
        Authorization: `Bearer ${personal.token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'mexerica-backend',
      },
      body: JSON.stringify(payload),
    },
    'github_write_failed',
  )

  return c.json({ ok: true, data })
})
