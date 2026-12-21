import { expect, test } from 'bun:test'

import { fakeKeepaProtocol } from './keepa-protocol.fixture'

test('local Keepa protocol refuses missing and invalid authorization and limits calls', async () => {
  const server = fakeKeepaProtocol()
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'get_products', arguments: {} },
  })
  const send = (authorization?: string) =>
    fetch(server.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(authorization ? { authorization } : {}) },
      body,
    })

  try {
    expect((await send()).status).toBe(401)
    expect((await send('Bearer invalid')).status).toBe(401)
    server.setLimit(1)
    expect((await send('Bearer at-1')).status).toBe(200)
    expect((await send('Bearer at-1')).status).toBe(429)
    expect(server.calls).toEqual(['get_products'])
  } finally {
    server.stop()
  }
})
