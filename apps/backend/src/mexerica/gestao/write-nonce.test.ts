import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { OFFICIAL_API_URL } from '@/mexerica/product-urls'

import { OWNER_TOKEN, setup, signedRequest } from './app-test-support'

import { requiresReadNonce, requiresWriteNonce } from './nonces'

const ordinary = [
  '/v1/people/actions/ask',
  '/v1/people/actions/confirm',
  '/v1/tickets/ask',
  '/v1/tickets/reply',
  '/v1/tickets/status',
  '/v1/tickets/notify',
  '/v1/stock/add',
  '/v1/stock/address',
  '/v1/stock/change',
  '/v1/stock/enroll',
]
const restricted = [
  '/v1/moderation/decide',
  '/v1/publication-review/approve',
  '/v1/publication-review/reject',
]
const post = (path: string, body: object = {}) =>
  signedRequest(path, { method: 'POST', body: JSON.stringify(body), session: OWNER_TOKEN })

describe('the shared write guard', () => {
  const support = { ...config.mexericaSupportTickets }
  const gestao = { ...config.mexericaGestao }

  beforeAll(() => {
    Object.assign(config.mexericaSupportTickets, {
      enabled: true,
      chatEnabled: true,
      publicUrl: OFFICIAL_API_URL,
    })
    Object.assign(config.mexericaGestao, { enabled: true, listenHost: 'entry', entry: {} })
  })
  afterAll(() => {
    Object.assign(config.mexericaSupportTickets, support)
    Object.assign(config.mexericaGestao, gestao)
  })

  test('every write refuses before running when the shared guard is unavailable', async () => {
    const standard = setup({
      peopleEnabled: true,
      claimNonce: () => Promise.resolve('unavailable'),
      data: { stock: { confirmEnrollment: () => Promise.resolve(false) } },
    })
    const moderation = setup({
      moderationOperator: 'u-owner',
      publicationReview: true,
      claimNonce: () => Promise.resolve('unavailable'),
    })

    for (const [routes, replica] of [
      [ordinary, standard],
      [restricted, moderation],
    ] as const) {
      for (const path of routes) {
        const answer = await replica.app.fetch(post(path))

        expect(answer.status).toBe(503)
        expect(await answer.json()).toEqual({ error: { code: 'write_unavailable' } })
      }
      expect(replica.entries).toHaveLength(routes.length)
      for (const entry of replica.entries)
        expect(entry).toMatchObject({ outcome: 'refused', reason: 'write_unavailable' })
    }

    expect(
      (await standard.app.fetch(signedRequest('/v1/me', { session: OWNER_TOKEN }))).status,
    ).toBe(200)
    for (const path of ['/v1/tickets/read', '/v1/moderation/read', '/v1/publication-review/read']) {
      const answer = await moderation.app.fetch(post(path))

      expect(answer.status).toBe(400)
    }
  })

  test('billing and people reads need the shared guard, and billing actions count as writes', () => {
    expect(requiresReadNonce('billing.read')).toBe(true)
    expect(requiresReadNonce('people.read')).toBe(true)
    expect(requiresReadNonce('stock.read')).toBe(false)
    expect(requiresWriteNonce('billing.act', false)).toBe(true)
  })

  test('disabled support refuses writes without asking the shared guard', async () => {
    let claims = 0
    const { app } = setup({
      claimNonce: () => {
        claims += 1

        return Promise.resolve('unavailable')
      },
    })

    config.mexericaSupportTickets.chatEnabled = false
    try {
      const answer = await app.fetch(post('/v1/tickets/ask'))

      expect(answer.status).toBe(409)
      expect(await answer.json()).toEqual({ error: { code: 'support_disabled' } })
      expect(claims).toBe(0)
    } finally {
      config.mexericaSupportTickets.chatEnabled = true
    }
  })

  test('two replicas share the decision and only one can make the change', async () => {
    const claims = new Set<string>()
    const writes: string[] = []
    const deps = {
      claimNonce: (nonce: string) => {
        const claim = claims.has(nonce) ? ('repeated' as const) : ('claimed' as const)

        claims.add(nonce)

        return Promise.resolve(claim)
      },
      data: {
        stock: {
          add: (_operator: unknown, { providerRef }: { providerRef: string }) => {
            writes.push(providerRef)

            return Promise.resolve('machine')
          },
        },
      },
    }
    const one = setup(deps)
    const two = setup(deps)
    const change = post('/v1/stock/add', {
      provider: 'provider-a',
      providerRef: 'contract-001',
      region: 'eu',
    })
    const results = await Promise.all([
      one.app.fetch(change.clone() as Request),
      two.app.fetch(change),
    ])
    const rejected = results.find((response) => response.status === 409)

    expect(results.map((response) => response.status).sort((a, b) => a - b)).toEqual([200, 409])
    expect(await rejected?.json()).toEqual({ error: { code: 'request_repeated' } })
    expect(writes).toEqual(['contract-001'])
    const entries = [...one.entries, ...two.entries]

    expect(entries).toHaveLength(2)
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: 'stock.add', outcome: 'allowed' }),
        expect.objectContaining({
          action: 'stock.add',
          outcome: 'refused',
          reason: 'request_repeated',
        }),
      ]),
    )
  })
})
