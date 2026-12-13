import { describe, expect, test } from 'bun:test'

import { killMachine } from '@/lib/agent/devices/instabox-machines'

type Seen = { method: string; path: string; confirm: string | null; apiKey: string | null }

/** An instabox that, as the live API does, deletes a machine only when the DELETE confirms it. */
function instabox(seen: Seen[]) {
  return ((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    const headers = new Headers(init?.headers)
    const method = init?.method ?? 'GET'
    const confirm = headers.get('X-Confirm-Delete')

    seen.push({ method, path: url.pathname, confirm, apiKey: headers.get('X-API-Key') })
    if (method === 'DELETE' && url.pathname === '/v1/machines/m%2F1') {
      if (confirm !== 'm/1')
        return Promise.resolve(
          Response.json(
            {
              error: {
                code: 'confirmation_required',
                message: 'send X-Confirm-Delete; nothing was deleted',
              },
            },
            { status: 409 },
          ),
        )

      return Promise.resolve(Response.json({ id: 'op1', type: 'delete', state: 'pending' }))
    }
    if (method === 'GET' && url.pathname === '/v1/operations/op1')
      return Promise.resolve(Response.json({ id: 'op1', type: 'delete', state: 'succeeded' }))

    return Promise.resolve(Response.json({ error: { code: 'not_found' } }, { status: 404 }))
  }) as typeof fetch
}

const conn = (seen: Seen[]) => ({
  apiKey: 'team-key',
  apiUrl: 'https://instabox.test',
  pollIntervalMs: 1,
  fetch: instabox(seen),
})

describe('deleting a machine on instabox', () => {
  test('confirms the delete with the machine id, so instabox deletes it', async () => {
    const seen: Seen[] = []

    await killMachine(conn(seen), 'm/1')
    expect(seen.map(({ method, path, confirm }) => ({ method, path, confirm }))).toEqual([
      { method: 'DELETE', path: '/v1/machines/m%2F1', confirm: 'm/1' },
      { method: 'GET', path: '/v1/operations/op1', confirm: null },
    ])
    // The account's own key still goes with every call.
    expect(seen.every((call) => call.apiKey === 'team-key')).toBe(true)
  })

  test('a machine instabox no longer has is already deleted', async () => {
    const seen: Seen[] = []

    await killMachine(conn(seen), 'gone')
    expect(seen).toEqual([
      { method: 'DELETE', path: '/v1/machines/gone', confirm: 'gone', apiKey: 'team-key' },
    ])
  })
})
