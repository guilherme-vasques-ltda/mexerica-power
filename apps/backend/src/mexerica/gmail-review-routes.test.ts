// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { memoryReviewStore } from '@/lib/test/fake-gmail-review-store'

import { createGmailReviewRoutes } from './gmail-review-routes'
import { createGmailReviewService } from './gmail-review-service'

import type { ReviewRouteDeps } from './gmail-review-routes'
import type { LocalState, RemoteState } from './gmail-review-snapshot'
import type { OriginBinding } from './gmail-review-store'
import type { AuthVariables } from '@/middleware/auth'

const NOW = Date.parse('2026-12-15T12:00:00.000Z')
const scope = { teamId: 'team-1', ownerId: 'owner', sessionId: 'session-1' }
const origin: OriginBinding = {
  sub: 'owner',
  own: 'owner',
  sid: 'session-1',
  tid: 'team-1',
  hum: true,
  jti: 'jti-1',
  iat: 1,
  exp: Math.floor(NOW / 1000) + 3600,
  ori: 'https://api.test',
}
const local: LocalState = {
  botId: 'bot-1',
  credentialId: 'cred-1',
  credentialFingerprint: 'fp',
  login: 'dona@exemplo.test',
  composioAccountId: 'ca_1',
  composioUserId: 'team-1:owner',
  policyRevision: null,
}
const remote: RemoteState = {
  accountStatus: 'ACTIVE',
  accountUserId: 'team-1:owner',
  accountToolkit: 'gmail',
  verifiedLogin: 'dona@exemplo.test',
  tool: {
    slug: 'GMAIL_SEND_EMAIL',
    toolkit: 'gmail',
    version: 'v1',
    schemaHash: 's',
    plainTextFlag: false,
  },
}

let clock: number
let sends: string[]
let enabled: boolean
let store: ReturnType<typeof memoryReviewStore>
let ids: number

const sortedKeys = (value: unknown) =>
  Object.keys(value as object).sort((x, y) => x.localeCompare(y))

const service = () =>
  createGmailReviewService({
    store,
    local: () => Promise.resolve(structuredClone(local)),
    remote: () => Promise.resolve(structuredClone(remote)),
    send: (body) => {
      sends.push(body)

      return Promise.resolve('sent')
    },
    now: () => clock,
    newId: () => {
      ids += 1

      return `0000000${String(ids)}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`
    },
  })

const deps = (): ReviewRouteDeps => ({
  conversationScope: (_c, userId, sessionId) =>
    Promise.resolve(userId === 'owner' && sessionId === 'session-1' ? { ...scope } : null),
  store,
  service: service(),
  enabled: () => enabled,
  now: () => clock,
})

function appFor(routeDeps: ReviewRouteDeps) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.onError((error, c) =>
    error instanceof AppError
      ? c.json({ code: error.code }, error.status as 400)
      : c.json({ code: 'internal' }, 500),
  )
  app.use(async (c, next) => {
    c.set('userId', c.req.header('x-user') ?? 'owner')
    if (c.req.header('x-session') !== 'none') c.set('sessionId', 'login-session')
    if (c.req.header('x-cli')) c.set('cliToken', { kind: c.req.header('x-cli') } as never)
    if (c.req.header('x-run')) c.set('agentRun', true)
    await next()
  })
  app.route('/agent', createGmailReviewRoutes(routeDeps))

  return app
}

let app: ReturnType<typeof appFor>
const base = '/agent/conversations/session-1/gmail-reviews'
const get = (path = '', headers: Record<string, string> = {}) =>
  app.request(`${base}${path}`, { headers })
const decide = (id: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(`${base}/${id}/decision`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

async function propose(subject = 'Relatório semanal', requestId = 'r1') {
  const created = await service().propose({
    origin,
    selection: null,
    requestId,
    mail: { to: 'ana@exemplo.test', subject, body: 'Olá, Ana.\r\nSegue o relatório.' },
  })

  return {
    id: created.approvalId,
    revision: (await store.get(scope, created.approvalId))!.revision,
  }
}

beforeEach(() => {
  clock = NOW
  sends = []
  enabled = true
  ids = 0
  store = memoryReviewStore(() => clock)
  app = appFor(deps())
})

describe('who may read and decide', () => {
  test('only a signed-in session: no CLI token of any kind, agent token or agent run', async () => {
    const { id, revision } = await propose()

    for (const headers of [
      { 'x-session': 'none' },
      { 'x-cli': 'personal' },
      { 'x-cli': 'agent' },
      { 'x-run': '1' },
    ] as Record<string, string>[]) {
      expect((await get('', headers)).status).toBe(403)
      expect((await get(`/${id}`, headers)).status).toBe(403)
      expect((await decide(id, { revision, decision: 'allow' }, headers)).status).toBe(403)
    }
    expect(sends).toHaveLength(0)
  })

  test("someone else's conversation, or another conversation, reads as not found", async () => {
    const { id, revision } = await propose()

    expect((await get('', { 'x-user': 'teammate' })).status).toBe(404)
    expect(
      (await decide(id, { revision, decision: 'allow' }, { 'x-user': 'teammate' })).status,
    ).toBe(404)
    expect((await app.request(`/agent/conversations/session-2/gmail-reviews/${id}`)).status).toBe(
      404,
    )
    expect(sends).toHaveLength(0)
  })
})

describe('reading', () => {
  test('the owner sees where the address appeared only while the message is pending', async () => {
    const { id, revision } = await propose()
    const recipientSource = { message: true, outside: 'page' } as const

    store.rows.get(id)!.recipientSource = recipientSource
    expect(await (await get()).json()).toMatchObject({ pending: [{ recipientSource }] })
    expect(await (await get('/' + id)).json()).toMatchObject({ recipientSource })
    await decide(id, { revision, decision: 'reject' })
    expect(await (await get('/' + id)).text()).not.toContain('recipientSource')
  })

  test('lists pending proposals with full text and receipts without it, never cached', async () => {
    const first = await propose()
    const second = await propose('Outro assunto', 'r2')

    await decide(second.id, { revision: second.revision, decision: 'reject' })
    const res = await get()
    const body = (await res.json()) as Record<string, unknown>

    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(body).toEqual({
      version: 1,
      enabled: true,
      pending: [
        {
          approvalId: first.id,
          kind: 'gmail.send.v1',
          revision: first.revision,
          expiresAt: new Date(NOW + 600_000).toISOString(),
          from: 'dona@exemplo.test',
          to: 'ana@exemplo.test',
          subject: 'Relatório semanal',
          body: 'Olá, Ana.\nSegue o relatório.',
          status: 'pending',
        },
      ],
      nextCursor: null,
      receipts: [
        { approvalId: second.id, status: 'rejected', at: expect.any(String), code: 'rejected' },
      ],
    })
  })

  test('the list has the shape the Desktop contract fixture is parsed from', async () => {
    const { id, revision } = await propose()

    await decide(id, { revision, decision: 'allow' })
    await propose('Pendente', 'r2')
    const fixture = JSON.parse(
      readFileSync(
        join(import.meta.dir, '../../../desktop/src/mexerica/gmail-review/contract.fixture.json'),
        'utf8',
      ),
    ) as { list: { pending: unknown[]; receipts: unknown[] } }
    const body = (await (await get()).json()) as typeof fixture.list

    expect(sortedKeys(body)).toEqual(sortedKeys(fixture.list))
    expect(sortedKeys(body.pending[0])).toEqual(sortedKeys(fixture.list.pending[0]))
    expect(sortedKeys(body.receipts[0])).toEqual(sortedKeys(fixture.list.receipts[0]))
  })

  test('one proposal reads in full while pending, then as a receipt with no text', async () => {
    const { id, revision } = await propose()

    expect(await (await get(`/${id}`)).json()).toMatchObject({
      status: 'pending',
      to: 'ana@exemplo.test',
    })
    await decide(id, { revision, decision: 'allow' })
    const receipt = await (await get(`/${id}`)).json()

    expect(receipt).toEqual({
      approvalId: id,
      status: 'sent',
      at: expect.any(String),
      code: 'sent',
    })
    clock += 11 * 60_000
    const other = await propose('Outro', 'r3')

    clock += 11 * 60_000
    expect(await (await get(`/${other.id}`)).json()).toMatchObject({
      status: 'expired',
      code: 'expired',
    })
    expect((await get('/not a valid id')).status).toBe(404)
  })

  test('with the feature off, pending proposals are hidden and cannot be decided', async () => {
    const { id, revision } = await propose()

    enabled = false
    expect(await (await get()).json()).toMatchObject({ enabled: false, pending: [] })
    const res = await decide(id, { revision, decision: 'allow' })

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ code: 'gmail_review_disabled' })
    expect(sends).toHaveLength(0)
  })
})

describe('deciding', () => {
  test('approve, edit and reject each settle the proposal once', async () => {
    const a = await propose('A', 'ra')
    const b = await propose('B', 'rb')
    const c = await propose('C', 'rc')

    expect(await (await decide(a.id, { revision: a.revision, decision: 'allow' })).json()).toEqual({
      approvalId: a.id,
      status: 'sent',
    })
    expect(
      await (
        await decide(b.id, {
          revision: b.revision,
          decision: 'edit_allow',
          edit: { subject: 'B editado', body: 'Novo corpo' },
        })
      ).json(),
    ).toEqual({ approvalId: b.id, status: 'sent' })
    expect((await decide(c.id, { revision: c.revision, decision: 'reject' })).status).toBe(200)
    expect(
      sends.map(
        (body) => (JSON.parse(body) as { arguments: { subject: string } }).arguments.subject,
      ),
    ).toEqual(['A', 'B editado'])
    expect((await decide(a.id, { revision: a.revision, decision: 'allow' })).status).toBe(409)
    expect(sends).toHaveLength(2)
  })

  test('400, 413 and 422 keep the proposal and never echo the payload', async () => {
    const { id, revision } = await propose()
    const secret = 'CONTEUDO-SECRETO'

    for (const [body, status] of [
      ['{', 400],
      [{ revision, decision: 'allow', messageId: secret }, 400],
      [{ revision, decision: 'edit_allow', edit: { subject: `${secret}\n`, body: 'x' } }, 422],
      ['x'.repeat(65 * 1024), 413],
    ] as const) {
      const res = await decide(id, body)
      const text = await res.text()

      expect(res.status).toBe(status)
      expect(text).not.toContain(secret)
    }
    expect((await store.get(scope, id))?.status).toBe('pending')
    expect(sends).toHaveLength(0)
  })
  test('legacy v1 clients cannot blindly read or approve stamped proposals without provenanceFooter=1 (MEP-900)', async () => {
    const stamp = '---\nRequested by Bob (bob@acme.test) via Mexerica bot "bot:session-1"'
    const created = await service().propose({
      origin,
      selection: null,
      requestId: 'req-stamped-route',
      mail: { to: 'ana@exemplo.test', subject: 'Com carimbo', body: 'Corpo' },
      provenanceStamp: stamp,
    })
    const revision = (await store.get(scope, created.approvalId))!.revision

    // List bumps contract version to 2 whenever a pending review carries provenanceStamp so legacy v1 rejects it.
    const listRes = await get()

    expect(listRes.status).toBe(200)
    expect(await listRes.json()).toMatchObject({
      version: 2,
      pending: [{ approvalId: created.approvalId, body: 'Corpo', provenanceStamp: stamp }],
    })

    // Single read without provenanceFooter=1 returns 409 client_upgrade_required.
    const legacyRead = await get(`/${created.approvalId}`)

    expect(legacyRead.status).toBe(409)
    expect(await legacyRead.json()).toEqual({ code: 'client_upgrade_required' })

    // Decision without provenanceFooter=1 returns 409 client_upgrade_required and sends nothing.
    const legacyDecide = await decide(created.approvalId, { revision, decision: 'allow' })

    expect(legacyDecide.status).toBe(409)
    expect(await legacyDecide.json()).toEqual({ code: 'client_upgrade_required' })
    expect(sends).toHaveLength(0)

    // Updated Desktop client advertising provenanceFooter=1 reads and approves cleanly.
    const modernRead = await get(`/${created.approvalId}?provenanceFooter=1`)

    expect(modernRead.status).toBe(200)
    expect(await modernRead.json()).toMatchObject({
      approvalId: created.approvalId,
      body: 'Corpo',
      provenanceStamp: stamp,
    })

    const modernDecide = await app.request(
      `${base}/${created.approvalId}/decision?provenanceFooter=1`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ revision, decision: 'allow' }),
      },
    )

    expect(modernDecide.status).toBe(200)
    expect(sends).toHaveLength(1)
    expect(JSON.parse(sends[0]!).arguments.body).toBe(`Corpo\n\n${stamp}`)
  })
})

describe('the error envelope the Desktop reads', () => {
  test('a refusal comes in the standard envelope, with a fixed text and only safe details', async () => {
    const { errorHandler } = await import('@/lib/errors')
    const real = new Hono<{ Variables: AuthVariables }>()

    real.onError(errorHandler)
    real.use(async (c, next) => {
      c.set('userId', 'owner')
      c.set('sessionId', 'login-session')
      await next()
    })
    real.route('/agent', createGmailReviewRoutes(deps()))
    const { id, revision } = await propose()
    const secret = 'CONTEUDO-SECRETO'
    const res = await real.request(`${base}/${id}/decision`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        revision,
        decision: 'edit_allow',
        edit: { subject: `${secret}\n`, body: 'x' },
      }),
    })
    const text = await res.text()

    expect(res.status).toBe(422)
    expect(JSON.parse(text)).toMatchObject({
      error: {
        code: 'invalid_field',
        message: 'A field is not accepted. Nothing was sent.',
        details: { field: 'subject', problem: 'forbidden_character' },
      },
    })
    expect(text).not.toContain(secret)
    await real.request(`${base}/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ revision, decision: 'reject' }),
    })
    const again = await real.request(`${base}/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ revision, decision: 'allow' }),
    })

    expect(again.status).toBe(409)
    expect(await again.json()).toMatchObject({
      error: { code: 'already_decided', details: { status: 'rejected' } },
    })
  })
})
