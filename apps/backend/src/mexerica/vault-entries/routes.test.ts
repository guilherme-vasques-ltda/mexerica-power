import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'

import type { EntryWrite } from './store'

// Run with: cd apps/backend && bun test src/mexerica/vault-entries/routes.test.ts

const OWNER = '64b5f1c2e4b0a1d2c3e4f5a6'
const ID = '123e4567-e89b-42d3-a456-426614174000'
const DEVICE = '223e4567-e89b-42d3-a456-426614174000'
let enabled = true
let files: { dir: string } | null = { dir: '/data/vault-files' }
let calls: unknown[][] = []

useIdentity({
  authenticateToken: async (token) => {
    if (token === 'cli-token')
      return { user: { id: OWNER }, cliToken: { id: 'c', kind: 'personal' as const, name: 't' } }
    if (token === 'agent-cli')
      return { user: { id: OWNER }, cliToken: { id: 'a', kind: 'agent' as const, name: 'a' } }
    if (token === 'bot-cli')
      return {
        user: { id: OWNER },
        cliToken: { id: 'b', kind: 'personal' as const, name: 'b', botSessionId: 's' },
      }
    if (token === 'run-token') return { user: { id: OWNER }, agentRun: true as const }

    return { user: { id: OWNER }, sessionId: 'sign-in' }
  },
})

const view = {
  id: ID,
  revision: 1,
  summary: 'c3U=',
  body: 'Ym8=',
  keys: [],
  rekey: false,
  updatedAt: 'now',
}
const routes = new Hono()
  .route(
    '/mexerica-vault',
    (await import('./routes')).createVaultEntryRoutes({
      settings: () => ({ enabled, files }),
      list: async (...args) => {
        calls.push(['list', ...args])

        return []
      },
      get: async (...args) => {
        calls.push(['get', ...args])

        return view
      },
      put: async (...args: [string, string, EntryWrite]) => {
        calls.push(['put', ...args])

        return view
      },
      putFile: async (...args) => {
        calls.push(['putFile', args[0], args[1], args[2].byteLength])

        return { id: args[1], size: args[2].byteLength }
      },
      getFile: async (...args) => {
        calls.push(['getFile', ...args])

        return new Uint8Array([1, 2, 3])
      },
      remove: async (...args) => {
        calls.push(['remove', ...args])
        if (args[2] !== 1) throw new AppError(409, 'vault_entry_changed', 'changed')
      },
    }),
  )
  .onError(errorHandler)

beforeEach(() => {
  enabled = true
  calls = []
})

const call = (path: string, init: RequestInit & { token?: string } = {}) => {
  const { token = 'owner-token', ...rest } = init
  const headers = new Headers(rest.headers)

  headers.set('Authorization', `Bearer ${token}`)
  headers.set('content-type', 'application/json')

  return routes.request(`/mexerica-vault${path}`, { ...rest, headers })
}
const write = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    summary: 'c3VtbWFyeQ==',
    body: 'Ym9keQ==',
    keys: [{ deviceId: DEVICE, wrapped: 'd3JhcHBlZA==' }],
    revision: null,
    ...over,
  })

test('capabilities say v2 entries only when the server has them on', async () => {
  expect(await (await call('/capabilities')).json()).toEqual({
    vaultEntries: { version: 2, documents: true },
  })
  files = null
  expect(await (await call('/capabilities')).json()).toEqual({
    vaultEntries: { version: 2, documents: false },
  })
  files = { dir: '/data/vault-files' }
  enabled = false
  expect(await (await call('/capabilities')).json()).toEqual({})
})

test('off, every entry route is not found, and nothing reaches the store', async () => {
  enabled = false
  for (const [method, path] of [
    ['GET', '/entries'],
    ['GET', `/entries/${ID}`],
    ['PUT', `/entries/${ID}`],
    ['DELETE', `/entries/${ID}?revision=1`],
  ]) {
    const response = await call(path!, { method, body: method === 'PUT' ? write() : undefined })

    expect([path, response.status]).toEqual([path, 404])
  }
  expect(calls).toEqual([])
})

test('the person, in the app or with a personal token, lists, reads, writes and deletes', async () => {
  for (const token of ['owner-token', 'cli-token']) {
    expect((await call('/entries', { token })).status).toBe(200)
    expect((await call(`/entries/${ID}`, { token })).status).toBe(200)
    expect((await call(`/entries/${ID}`, { token, method: 'PUT', body: write() })).status).toBe(200)
    expect((await call(`/entries/${ID}?revision=1`, { token, method: 'DELETE' })).status).toBe(204)
  }
  expect(calls.find(([op]) => op === 'put')).toEqual([
    'put',
    OWNER,
    ID,
    {
      summary: 'c3VtbWFyeQ==',
      body: 'Ym9keQ==',
      keys: [{ deviceId: DEVICE, wrapped: 'd3JhcHBlZA==' }],
      revision: null,
    },
  ])
})

test('a Bot, a Bot token or a task reaches no entry, not even to read it', async () => {
  for (const token of ['agent-cli', 'bot-cli', 'run-token']) {
    expect((await call('/entries', { token })).status).toBe(403)
    expect((await call(`/entries/${ID}`, { token })).status).toBe(403)
    expect((await call(`/entries/${ID}`, { token, method: 'PUT', body: write() })).status).toBe(403)
    expect((await call(`/entries/${ID}?revision=1`, { token, method: 'DELETE' })).status).toBe(403)
  }
  expect(calls).toEqual([])
})

test('an id that is no UUID is not found; a bad write or revision is refused', async () => {
  expect((await call('/entries/banco-x')).status).toBe(404)
  expect((await call('/entries/..%2Fx', { method: 'PUT', body: write() })).status).toBe(404)
  for (const body of [
    write({ revision: 0 }),
    write({ revision: '1' }),
    write({ keys: [] }),
    write({ keys: [{ deviceId: 'not-a-uuid', wrapped: 'd3JhcHBlZA==' }] }),
    write({ summary: 'not base64!' }),
    write({ body: 'A'.repeat(90_004) }),
    write({ type: 'site' }),
    write({ name: 'Banco X' }),
    '{',
  ])
    expect((await call(`/entries/${ID}`, { method: 'PUT', body })).status).toBe(400)
  for (const query of ['', '?revision=0', '?revision=x', '?revision=1.5'])
    expect((await call(`/entries/${ID}${query}`, { method: 'DELETE' })).status).toBe(400)
  expect(calls).toEqual([])
})

test('an id in capitals is refused, never folded to another entry', async () => {
  for (const [method, path] of [
    ['GET', `/entries/${ID.toUpperCase()}`],
    ['PUT', `/entries/${ID.toUpperCase()}`],
    ['DELETE', `/entries/${ID.toUpperCase()}?revision=1`],
  ])
    expect(
      (await call(path!, { method, body: method === 'PUT' ? write() : undefined })).status,
    ).toBe(404)
  expect(calls).toEqual([])
})

test('a stale delete is refused with its own code', async () => {
  const response = await call(`/entries/${ID}?revision=2`, { method: 'DELETE' })

  expect(response.status).toBe(409)
  expect(await response.json()).toMatchObject({ error: { code: 'vault_entry_changed' } })
})

test('a sealed file goes up and comes back, for the person only and only when on', async () => {
  const up = (token = 'owner-token', body: Uint8Array = new Uint8Array(64)) =>
    call(`/files/${ID}`, { method: 'PUT', token, body })

  expect((await up()).status).toBe(201)
  const down = await call(`/files/${ID}`)

  expect(down.headers.get('cache-control')).toBe('no-store')
  expect(new Uint8Array(await down.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
  expect(calls).toEqual([
    ['putFile', OWNER, ID, 64],
    ['getFile', OWNER, ID],
  ])
  calls = []
  for (const token of ['agent-cli', 'bot-cli', 'run-token']) {
    expect((await up(token)).status).toBe(403)
    expect((await call(`/files/${ID}`, { token })).status).toBe(403)
  }
  expect((await up('owner-token', new Uint8Array(10 * 1024 * 1024 + 29))).status).toBe(413)
  expect((await call('/files/not-a-uuid')).status).toBe(404)
  enabled = false
  expect((await up()).status).toBe(404)
  expect(calls).toEqual([])
})

test('an entry write may list up to four file ids, and nothing else', async () => {
  const file = '323e4567-e89b-42d3-a456-426614174000'

  expect(
    (await call(`/entries/${ID}`, { method: 'PUT', body: write({ files: [file] }) })).status,
  ).toBe(200)
  expect(calls.at(-1)).toMatchObject(['put', OWNER, ID, { files: [file] }])
  for (const files of [['nope'], Array.from({ length: 5 }, () => file), [file.toUpperCase()]])
    expect((await call(`/entries/${ID}`, { method: 'PUT', body: write({ files }) })).status).toBe(
      400,
    )
})
