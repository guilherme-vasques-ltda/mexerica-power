import { describe, expect, test } from 'bun:test'

import { OWNER_TOKEN, setup as entry, signedRequest } from './app-test-support'

const setup = (options?: Parameters<typeof entry>[0]) => entry({ peopleEnabled: true, ...options })

const TARGET = 'a'.repeat(24)
const VIEWER_TOKEN = 'v'.repeat(43)
const page = {
  people: [],
  total: 0,
  onlineTotal: 0,
  onlineWindowMinutes: 5,
  generatedAt: '',
  signInsRecordedSince: null,
  nextCursor: null,
}

describe('people at the private entry', () => {
  const post = (path: string, body: unknown, session = OWNER_TOKEN) =>
    signedRequest(path, { method: 'POST', body: JSON.stringify(body), session })

  test('restricted management opens stock for its designated owner and People when enabled', async () => {
    const settings = {
      moderationOperator: 'u-owner',
      publicationReview: true,
      data: { people: { list: () => Promise.resolve(page) } },
    }
    const me = async (app: ReturnType<typeof setup>['app']) =>
      (await app.fetch(signedRequest('/v1/me', { session: OWNER_TOKEN }))).json()
    const off = setup({ ...settings, peopleEnabled: false }).app
    const on = setup({ ...settings, peopleEnabled: true }).app

    expect(await me(off)).toMatchObject({
      capabilities: [
        'self.read',
        'moderation.read',
        'moderation.decide',
        'publication_review.read',
        'publication_review.decide',
        'stock.read',
        'stock.write',
      ],
    })
    expect((await off.fetch(post('/v1/people/list', {}))).status).toBe(404)
    expect((await off.fetch(signedRequest('/v1/overview', { session: OWNER_TOKEN }))).status).toBe(
      404,
    )
    expect((await off.fetch(post('/v1/people/actions/confirm', {}))).status).toBe(404)
    expect(await me(on)).toMatchObject({
      capabilities: expect.arrayContaining([
        'moderation.read',
        'publication_review.read',
        'overview.read',
        'accounts.search',
        'people.read',
        'people.act',
        'stock.read',
        'stock.write',
      ]),
    })
    expect((await on.fetch(post('/v1/people/list', {}))).status).toBe(200)
    expect((await on.fetch(post('/v1/accounts/read', {}))).status).toBe(404)
    expect(
      (
        await setup({ ...settings, moderationOperator: 'different-owner' }).app.fetch(
          post('/v1/people/list', {}),
        )
      ).status,
    ).toBe(403)
  })

  test('People is not served without a shared nonce claim', async () => {
    const { app, entries } = setup({
      claimNonce: () => Promise.resolve('unavailable'),
      data: { people: { list: () => Promise.reject(new Error('read without a claim')) } },
    })

    expect((await app.fetch(post('/v1/people/list', {}))).status).toBe(404)
    const write = await app.fetch(post('/v1/people/actions/confirm', {}))

    expect(write.status).toBe(503)
    expect(await write.json()).toEqual({ error: { code: 'write_unavailable' } })
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      action: 'people.action-confirm',
      outcome: 'refused',
      reason: 'write_unavailable',
    })
  })

  test('a viewer reads nobody in full and changes nothing', async () => {
    const { app, entries } = setup({
      sessions: { [VIEWER_TOKEN]: { id: 's2', userId: 'u-viewer', passkeyAt: new Date() } },
      grants: { 'u-viewer': { id: 'op-viewer', userId: 'u-viewer', role: 'viewer' } },
      data: { people: { list: () => Promise.reject(new Error('read without permission')) } },
    })

    for (const path of [
      '/v1/people/list',
      '/v1/people/read',
      '/v1/people/sign-ins',
      '/v1/people/actions/ask',
      '/v1/people/actions/confirm',
    ])
      expect((await app.fetch(post(path, {}, VIEWER_TOKEN))).status).toBe(403)
    expect((await app.fetch(post('/v1/people/list', {}, 'x'.repeat(43)))).status).toBe(401)
    expect(entries.every((entry) => entry.outcome === 'refused')).toBe(true)
  })

  test('a search is recorded without its term', async () => {
    const { app, entries } = setup({ data: { people: { list: () => Promise.resolve(page) } } })

    expect((await app.fetch(post('/v1/people/list', { query: 'ana@example.test' }))).status).toBe(
      200,
    )
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ action: 'people.list', outcome: 'allowed' })
    expect(JSON.stringify(entries)).not.toContain('ana@')
  })

  test('browsing the list has a limit of its own, which the page refreshing itself does not spend', async () => {
    const { app } = setup({
      browsesPer10Minutes: 2,
      data: { people: { list: () => Promise.resolve(page) } },
    })
    const ask = async (body: unknown) => (await app.fetch(post('/v1/people/list', body))).status

    for (let i = 0; i < 5; i++) expect(await ask({ auto: true })).toBe(200)
    expect(await ask({ query: 'a' })).toBe(200)
    // Asking for a page is browsing, whatever the request calls itself.
    const cursor = Buffer.from(JSON.stringify([0, TARGET])).toString('base64url')

    expect(await ask({ auto: true, cursor })).toBe(200)
    expect(await ask({})).toBe(429)
    expect(await ask({ auto: true })).toBe(200)
  })

  const acting = (recordFails: boolean | number = false) => {
    const applied: string[] = []
    const context = setup({
      recordFails,
      data: {
        personActions: {
          take: (_asker, ticket) =>
            Promise.resolve(ticket === 'good' ? { action: 'block', targetId: TARGET } : null),
          guard: () => Promise.resolve(null),
          apply: (action, id) => {
            applied.push(`${action}:${id}`)

            return Promise.resolve({ body: { done: action }, changed: true })
          },
        },
      },
    })

    return { ...context, applied }
  }

  test('a change is on record before it runs, and names who it was about', async () => {
    const { app, entries, applied } = acting()

    expect((await app.fetch(post('/v1/people/actions/confirm', { ticket: 'good' }))).status).toBe(
      200,
    )
    expect(applied).toEqual([`block:${TARGET}`])
    expect(entries[0]).toMatchObject({
      action: 'people.block',
      outcome: 'allowed',
      target: { kind: 'account', id: TARGET },
    })
  })

  test('a change that ran is never answered as if nothing had changed', async () => {
    const { app, applied } = acting(1)
    const answer = await app.fetch(post('/v1/people/actions/confirm', { ticket: 'good' }))

    expect(answer.status).toBe(200)
    expect(await answer.json()).toEqual({ done: 'block', recordIncomplete: true })
    expect(applied).toHaveLength(1)
  })

  test('with no confirmation, or no record of it, nothing changes', async () => {
    const wrong = acting()

    expect(
      (await wrong.app.fetch(post('/v1/people/actions/confirm', { ticket: 'bad' }))).status,
    ).toBe(409)
    expect(wrong.applied).toEqual([])
    const unrecorded = acting(true)

    expect(
      (await unrecorded.app.fetch(post('/v1/people/actions/confirm', { ticket: 'good' }))).status,
    ).toBe(503)
    expect(unrecorded.applied).toEqual([])
  })
})

describe('people directory and contact gate', () => {
  const request = (op: string, session = OWNER_TOKEN) =>
    signedRequest(`/v1/people/${op}`, { method: 'POST', body: '{}', session })

  test('the private area and its grants are checked before any lookup', async () => {
    const off = setup({ peopleEnabled: false }).app
    const enabled = setup().app

    for (const path of ['team', 'details', 'teams', 'contact/ask', 'contact/confirm']) {
      expect((await off.fetch(request(path))).status).toBe(404)
      const unauthorized = await enabled.fetch(request(path, 'x'.repeat(43)))

      expect(unauthorized.status).toBe(401)
    }
    expect((await enabled.fetch(request('details'))).status).toBe(400)
    expect((await enabled.fetch(request('team'))).status).toBe(400)
    const bad = await enabled.fetch(request('contact/ask'))

    expect(bad.status).toBe(409)
    expect(await bad.json()).toMatchObject({ error: { code: 'invalid_contact' } })
  })
})
