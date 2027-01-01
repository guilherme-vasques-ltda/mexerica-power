import { afterAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'

import { OWNER_TOKEN, NOW, setup, signedRequest } from './app-test-support'

const before = config.mexericaCloudSale.mode
const VIEWER_TOKEN = 'viewer-token-for-billing'
const OTHER_OWNER_TOKEN = 'other-owner-token-for-billing'

afterAll(() => {
  config.mexericaCloudSale.mode = before
})

describe('billing capability access', () => {
  test('only owners receive billing capabilities', async () => {
    config.mexericaCloudSale.mode = 'simulated'
    const owner = setup()
    const ownerMe = await owner.app.fetch(signedRequest('/v1/me', { session: OWNER_TOKEN }))
    const ownerCapabilities = ((await ownerMe.json()) as { capabilities: string[] }).capabilities

    expect(ownerCapabilities).toContain('billing.read')
    expect(ownerCapabilities).toContain('billing.act')

    const viewer = setup({
      sessions: { [VIEWER_TOKEN]: { id: 'session-viewer', userId: 'u-viewer', passkeyAt: NOW } },
      grants: { 'u-viewer': { id: 'operator-viewer', userId: 'u-viewer', role: 'viewer' } },
    })
    const viewerMe = await viewer.app.fetch(signedRequest('/v1/me', { session: VIEWER_TOKEN }))
    const viewerCapabilities = ((await viewerMe.json()) as { capabilities: string[] }).capabilities
    const refused = await viewer.app.fetch(
      signedRequest('/v1/billing/summary', {
        method: 'POST',
        session: VIEWER_TOKEN,
        body: '{}',
      }),
    )

    expect(viewerCapabilities).not.toContain('billing.read')
    expect(refused.status).toBe(403)
  })

  test('restricted mode grants billing.read only to its designated owner', async () => {
    config.mexericaCloudSale.mode = 'simulated'
    const designated = setup({ moderationOperator: 'u-owner' })
    const designatedMe = await designated.app.fetch(
      signedRequest('/v1/me', { session: OWNER_TOKEN }),
    )
    const designatedCapabilities = ((await designatedMe.json()) as { capabilities: string[] })
      .capabilities
    const other = setup({
      moderationOperator: 'u-owner',
      sessions: {
        [OTHER_OWNER_TOKEN]: { id: 'session-other', userId: 'u-other', passkeyAt: NOW },
      },
      grants: { 'u-other': { id: 'operator-other', userId: 'u-other', role: 'owner' } },
    })
    const refused = await other.app.fetch(
      signedRequest('/v1/billing/summary', {
        method: 'POST',
        session: OTHER_OWNER_TOKEN,
        body: '{}',
      }),
    )

    expect(designatedCapabilities).toContain('billing.read')
    expect(designatedCapabilities).toContain('billing.act')
    expect(refused.status).toBe(404)
  })

  test('a request already taken by another replica is not answered', async () => {
    const mode = config.mexericaCloudSale.mode

    config.mexericaCloudSale.mode = 'simulated'
    try {
      const { app } = setup({
        claimNonce: () => Promise.resolve('repeated'),
        data: { billing: { ports: () => ({}) as never } },
      })

      for (const path of [
        '/v1/billing/summary',
        '/v1/billing/customers',
        '/v1/billing/customer',
        '/v1/billing/payments',
        '/v1/billing/plans',
      ])
        expect(
          (
            await app.fetch(
              signedRequest(path, {
                method: 'POST',
                session: OWNER_TOKEN,
                body: '{}',
              }),
            )
          ).status,
        ).toBe(404)
    } finally {
      config.mexericaCloudSale.mode = mode
    }
  })

  test('the management operations are hidden when the cloud-sale switch is off', async () => {
    config.mexericaCloudSale.mode = 'off'
    const { app } = setup()
    const response = await app.fetch(
      signedRequest('/v1/billing/summary', {
        method: 'POST',
        session: OWNER_TOKEN,
        body: '{}',
      }),
    )

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: { code: 'not_found' } })
  })

  test('the lists ask the provider nothing with the sale off or before the read is recorded', async () => {
    const mode = config.mexericaCloudSale.mode

    config.mexericaCloudSale.mode = 'simulated'
    try {
      for (const [on, recordFails, status] of [
        [false, false, 404],
        [true, true, 503],
        [true, false, 503],
      ] as const) {
        let asked = 0
        const down = () => {
          asked++

          return Promise.reject(new Error('down'))
        }
        const { app } = setup({
          recordFails,
          data: {
            billing: {
              enabled: () => on,
              ports: () => ({ allPayments: down, offers: down }) as never,
            },
          },
        })

        for (const path of ['/v1/billing/payments', '/v1/billing/plans']) {
          const response = await app.fetch(
            signedRequest(path, { method: 'POST', session: OWNER_TOKEN, body: '{}' }),
          )

          expect(response.status).toBe(status)
        }
        expect(asked).toBe(on && !recordFails ? 2 : 0)
      }
    } finally {
      config.mexericaCloudSale.mode = mode
    }
  })
})
