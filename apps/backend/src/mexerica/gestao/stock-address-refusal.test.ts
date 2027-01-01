import { expect, test } from 'bun:test'

import { OWNER_TOKEN, setup, signedRequest } from './app-test-support'

const machineId = '11111111-2222-4333-8444-555555555555'

test('a refused stock address request records its machine target', async () => {
  const userId = 'u-viewer'
  const { app, entries } = setup({
    sessions: {
      [OWNER_TOKEN]: { id: 'session', userId, passkeyAt: new Date('2099-03-20T12:00:00Z') },
    },
    grants: { [userId]: { id: 'viewer', userId, role: 'viewer' } },
  })
  const response = await app.request(
    signedRequest('/v1/stock/address', {
      method: 'POST',
      session: OWNER_TOKEN,
      body: JSON.stringify({ id: machineId }),
    }),
  )

  expect(response.status).toBe(403)
  expect(entries.at(-1)).toMatchObject({
    action: 'stock.address.read',
    outcome: 'refused',
    target: { kind: 'machine', id: machineId },
  })
})
