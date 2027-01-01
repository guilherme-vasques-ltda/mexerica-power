import { afterEach, expect, test } from 'bun:test'

import { config } from '@/config'

import { billingActionOperations } from './billing-act'
import { OWNER_TOKEN, NOW, setup, signedRequest } from './app-test-support'

const previousMode = config.mexericaCloudSale.mode

afterEach(() => {
  config.mexericaCloudSale.mode = previousMode
})

test('billing preview and act require billing.act, not billing.read', () => {
  const operations = billingActionOperations()

  expect(operations['POST /v1/billing/preview']?.capability).toBe('billing.act')
  expect(operations['POST /v1/billing/act']?.capability).toBe('billing.act')
})

test('a viewer cannot preview or apply subscription actions', async () => {
  config.mexericaCloudSale.mode = 'simulated'
  const token = 'viewer-session-token'
  const app = setup({
    sessions: { [token]: { id: 'viewer-session', userId: 'viewer-user', passkeyAt: NOW } },
    grants: { 'viewer-user': { id: 'viewer-operator', userId: 'viewer-user', role: 'viewer' } },
  }).app

  for (const path of ['/v1/billing/preview', '/v1/billing/act']) {
    const response = await app.fetch(
      signedRequest(path, { method: 'POST', session: token, body: '{}' }),
    )

    expect(response.status).toBe(403)
  }
})

test('both routes are not found when cloud sale is switched off', async () => {
  config.mexericaCloudSale.mode = 'off'
  const app = setup({}).app

  for (const path of ['/v1/billing/preview', '/v1/billing/act']) {
    const response = await app.fetch(
      signedRequest(path, { method: 'POST', session: OWNER_TOKEN, body: '{}' }),
    )

    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ error: { code: 'not_found' } })
  }
})

test('an IP typed into the reason is rejected without echoing it', async () => {
  config.mexericaCloudSale.mode = 'simulated'
  const app = setup({}).app
  const response = await app.fetch(
    signedRequest('/v1/billing/preview', {
      method: 'POST',
      session: OWNER_TOKEN,
      body: JSON.stringify({
        teamId: '64b000000000000000000001',
        purchaseId: 'purchase-fixture',
        action: 'cancel',
        attemptKey: 'attempt-fixture-0001',
        teamName: 'Fixture team',
        reason: 'Customer asked from 192.0.2.1',
        when: 'now',
      }),
    }),
  )
  const answer = await response.text()

  expect(response.status).toBe(400)
  expect(answer).not.toContain('192.0.2.1')
})
