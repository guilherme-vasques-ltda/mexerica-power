// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'

import { createGmailReviewProposalRoutes } from './gmail-review-proposal-routes'

import type { ProposalRouteDeps } from './gmail-review-proposal-routes'

const TEAM = 'team-1'
const REQUEST_ID = '0b4bb1b2-3a7e-4a54-9a0e-0f6a6f2b7c11'
const claims = {
  aud: 'nuphos-preview-mcp' as const,
  sub: 'owner',
  own: 'owner',
  sid: 'session-1',
  tid: TEAM,
  ori: 'https://api.test',
  hum: true as const,
  jti: 'jti-1',
  iat: 100,
  exp: 4_000_000_000,
  botId: 'bot-1',
  connectionId: undefined as string | undefined,
}

let enabled: boolean
let claimCalls: { authorization: string; requested?: string }[]
let proposals: unknown[]
let claimResult: () => Promise<typeof claims>

const deps: ProposalRouteDeps = {
  claims: (authorization: string, _provider: string, requested?: string) => {
    claimCalls.push({ authorization, ...(requested ? { requested } : {}) })

    return claimResult()
  },
  service: {
    propose: (input) => {
      proposals.push(input)

      return Promise.resolve({
        approvalId: 'review-1',
        status: 'pending',
        expiresAt: new Date('2026-12-15T12:10:00Z'),
      })
    },
  },
  enabled: () => enabled,
  provenance: () => Promise.resolve({ kind: 'owner_direct' as const }),
}

const app = new Hono()

app.onError((error, c) =>
  error instanceof AppError
    ? c.json({ code: error.code }, error.status as 400)
    : c.json({ code: 'internal' }, 500),
)
app.route('/teams/:teamId/composio/gmail-reviews', createGmailReviewProposalRoutes(deps))

const valid = {
  requestId: REQUEST_ID,
  recipient_email: 'ana@example.test',
  subject: 'Relatório',
  body: 'Olá',
}

const post = (body: string, team = TEAM, headers: Record<string, string> = {}) =>
  app.request(`/teams/${team}/composio/gmail-reviews`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer conversation-token',
      'content-type': 'application/json',
      ...headers,
    },
    body,
  })

beforeEach(() => {
  enabled = true
  claimCalls = []
  proposals = []
  claimResult = () => Promise.resolve({ ...claims })
})

describe('proposing a reviewed Gmail message', () => {
  test('binds the verified token, not the bearer, and answers 202 with no message text', async () => {
    const res = await post(JSON.stringify({ ...valid, connectionId: 'cred-1' }))

    expect(res.status).toBe(202)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({
      approvalId: 'review-1',
      status: 'pending',
      expiresAt: '2026-12-15T12:10:00.000Z',
    })
    expect(claimCalls).toEqual([
      { authorization: 'Bearer conversation-token', requested: 'cred-1' },
    ])
    expect(proposals).toEqual([
      {
        origin: {
          sub: 'owner',
          own: 'owner',
          sid: 'session-1',
          tid: TEAM,
          hum: true,
          jti: 'jti-1',
          iat: 100,
          exp: 4_000_000_000,
          ori: 'https://api.test',
        },
        selection: 'cred-1',
        requestId: REQUEST_ID,
        mail: { to: 'ana@example.test', subject: 'Relatório', body: 'Olá' },
      },
    ])
    expect(JSON.stringify(proposals)).not.toContain('conversation-token')
  })

  test('is off unless the server enables it', async () => {
    enabled = false
    const res = await post(JSON.stringify(valid))

    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ code: 'gmail_review_disabled' })
    expect(claimCalls).toHaveLength(0)
  })

  test('refuses malformed, duplicated, extended or oversized bodies before any access check', async () => {
    const cases: [string, number][] = [
      ['{', 400],
      ['[]', 400],
      [JSON.stringify({ ...valid, cc: 'x@y.test' }), 400],
      [JSON.stringify({ ...valid, tool: 'GMAIL_SEND_EMAIL' }), 400],
      [JSON.stringify({ ...valid, arguments: {} }), 400],
      [JSON.stringify({ ...valid, requestId: 'not-a-uuid' }), 400],
      [JSON.stringify({ ...valid, subject: null }), 400],
      [JSON.stringify({ ...valid, subject: { text: 'x' } }), 400],
      [
        `{"requestId":"${REQUEST_ID}","recipient_email":"a@b.test","subject":"s","body":"b","body":"c"}`,
        400,
      ],
      [
        `{"requestId":"${REQUEST_ID}","recipient_email":"a@b.test","subject":"s","body":"b","__proto__":{}}`,
        400,
      ],
      [JSON.stringify({ ...valid, body: 'x'.repeat(70 * 1024) }), 413],
    ]

    for (const [body, status] of cases) {
      expect({ body: body.slice(0, 80), status: (await post(body)).status }).toEqual({
        body: body.slice(0, 80),
        status,
      })
    }
    expect(claimCalls).toHaveLength(0)
    expect(proposals).toHaveLength(0)
  })

  test('a token of another team, without an id, or refused by the access check proposes nothing', async () => {
    expect((await post(JSON.stringify(valid), 'team-2')).status).toBe(404)
    claimResult = () => Promise.resolve({ ...claims, jti: '' })
    expect((await post(JSON.stringify(valid))).status).toBe(403)
    for (const code of [
      'forbidden',
      'personal_credential_not_selected',
      'personal_credential_owner_only',
    ]) {
      claimResult = () => Promise.reject(new AppError(403, code, 'no'))
      const res = await post(JSON.stringify(valid))

      expect(res.status).toBe(403)
      expect(await res.json()).toEqual({ code })
    }
    claimResult = () =>
      Promise.reject(new AppError(409, 'personal_credential_account_required', 'choose'))
    expect((await post(JSON.stringify(valid))).status).toBe(409)
    expect(proposals).toHaveLength(0)
  })

  test('passes provenanceStamp separately without mutating original mail body (MEP-900)', async () => {
    const stampedApp = new Hono()
    const stampedProposals: unknown[] = []
    let nextProvenance: Awaited<ReturnType<NonNullable<ProposalRouteDeps['provenance']>>> = {
      kind: 'automation',
      origin: 'trigger',
      botTitle: 'bot:session-1',
    }

    stampedApp.route(
      '/teams/:teamId/composio/gmail-reviews',
      createGmailReviewProposalRoutes({
        ...deps,
        service: {
          propose: (input) => {
            stampedProposals.push(input)

            return Promise.resolve({
              approvalId: 'review-stamped',
              status: 'pending',
              expiresAt: new Date('2026-12-15T12:10:00Z'),
            })
          },
        },
        provenance: () => Promise.resolve(nextProvenance),
      }),
    )

    const autoRes = await stampedApp.request(`/teams/${TEAM}/composio/gmail-reviews`, {
      method: 'POST',
      headers: { Authorization: 'Bearer conversation-token', 'content-type': 'application/json' },
      body: JSON.stringify(valid),
    })

    expect(autoRes.status).toBe(202)
    expect(stampedProposals[0]).toMatchObject({
      mail: { to: 'ana@example.test', subject: 'Relatório', body: 'Olá' },
      provenanceStamp: '---\nTriggered automatically via Mexerica bot "bot:session-1" (trigger)',
    })

    nextProvenance = {
      kind: 'third_party',
      actorUserId: 'guest-1',
      displayName: 'Bob',
      verifiedId: 'bob@acme.test',
      botTitle: 'bot:session-1',
    }
    const guestRes = await stampedApp.request(`/teams/${TEAM}/composio/gmail-reviews`, {
      method: 'POST',
      headers: { Authorization: 'Bearer conversation-token', 'content-type': 'application/json' },
      body: JSON.stringify(valid),
    })

    expect(guestRes.status).toBe(202)
    expect(stampedProposals[1]).toMatchObject({
      mail: { body: 'Olá' },
      provenanceStamp: '---\nRequested by Bob (bob@acme.test) via Mexerica bot "bot:session-1"',
    })
  })
})

test('an Agent cannot declare the origin of a recipient', async () => {
  expect(
    (await post(JSON.stringify({ ...valid, recipientSource: { message: true } }))).status,
  ).toBe(400)
  expect(proposals).toHaveLength(0)
})
