import { expect, test } from 'bun:test'

import { NOW, OWNER_TOKEN, setup, signedRequest } from './app-test-support'

test('only the designated owner with a signed session sees the reports-only panel', async () => {
  const { app } = setup({
    moderationOperator: 'u-owner',
    sessions: {
      [OWNER_TOKEN]: { id: 's1', userId: 'u-owner', passkeyAt: NOW },
      other: { id: 's2', userId: 'different-owner', passkeyAt: NOW },
    },
    grants: {
      'u-owner': { id: 'op-owner', userId: 'u-owner', role: 'owner' },
      'different-owner': { id: 'op-other', userId: 'different-owner', role: 'owner' },
    },
  })
  const me = (session?: string) => app.fetch(signedRequest('/v1/me', { session }))
  const moderation = (path: string, session?: string, body = '{}') =>
    app.fetch(signedRequest(`/v1/moderation/${path}`, { method: 'POST', session, body }))

  expect((await me()).status).toBe(401)
  expect((await me('other')).status).toBe(403)
  expect((await moderation('list', 'other')).status).toBe(403)
  expect(await (await me(OWNER_TOKEN)).json()).toMatchObject({
    capabilities: [
      'self.read',
      'moderation.read',
      'moderation.decide',
      'stock.read',
      'stock.write',
    ],
  })
  expect(
    (
      await moderation(
        'decide',
        OWNER_TOKEN,
        '{"id":"507f1f77bcf86cd799439011","action":"suspend_account"}',
      )
    ).status,
  ).toBe(400)
  expect((await app.fetch(signedRequest('/v1/overview', { session: OWNER_TOKEN }))).status).toBe(
    404,
  )
  for (const path of ['/v1/accounts/list', '/v1/stock/list', '/v1/support-tickets'])
    expect(
      (await app.fetch(signedRequest(path, { method: 'POST', session: OWNER_TOKEN, body: '{}' })))
        .status,
    ).toBe(404)
  expect((await app.request('/v1/moderation/list', { method: 'POST' })).status).toBe(404)
})

test('ordinary Management owners cannot route to moderation', async () => {
  const { app } = setup()
  const request = signedRequest('/v1/moderation/list', {
    method: 'POST',
    session: OWNER_TOKEN,
    body: '{}',
  })

  expect((await app.fetch(request)).status).toBe(404)
})
