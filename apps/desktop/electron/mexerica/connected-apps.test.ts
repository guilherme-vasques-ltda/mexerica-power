import assert from 'node:assert/strict'
import { test } from 'node:test'

import { connectedAppsOffered } from '../../shared/mexerica/connected-apps.ts'
import { AtlasHttpError } from '../agent/http.ts'

import { listConnectedApps, revokeConnectedApp } from './connected-apps.ts'

const failing = (status: number) =>
  (async () => {
    throw new AtlasHttpError('No', status)
  }) as never

test('a server without the feature reads as none; any other failure is told', async () => {
  assert.equal(await listConnectedApps(failing(404)), null)
  await assert.rejects(listConnectedApps(failing(403)))
  await assert.rejects(listConnectedApps(failing(500)))
})

test('revoking asks for that one connection, and one already gone is done', async () => {
  const asked: unknown[] = []

  await revokeConnectedApp('a1-b2', (async (method: string, path: string) => {
    asked.push([method, path])
  }) as never)
  assert.deepEqual(asked, [['DELETE', '/mexerica/oauth/connections/a1-b2']])
  await revokeConnectedApp('a1-b2', failing(404))
  await assert.rejects(revokeConnectedApp('a1-b2', failing(500)))
  await assert.rejects(revokeConnectedApp('../sessions', failing(404)), /Invalid connection id/)
})

test('the section shows with an address to paste or a connection to end', () => {
  const connection = { id: 'a' } as never

  assert.equal(connectedAppsOffered(null), false)
  assert.equal(connectedAppsOffered(undefined), false)
  assert.equal(connectedAppsOffered({ address: null, connections: [] }), false)
  assert.equal(connectedAppsOffered({ address: 'https://a.test/mcp', connections: [] }), true)
  assert.equal(connectedAppsOffered({ address: null, connections: [connection] }), true)
})

test('a legacy client stays visible without read-only apps and ends through its own route', async () => {
  const paths: string[] = []
  const call = (async (method: string, path: string) => {
    paths.push(method + ' ' + path)
    if (path.startsWith('/mexerica')) throw new AtlasHttpError('No', 404)

    return {
      connections: [
        { id: 'mcp_abc', name: 'Client', local: true, lastUsedAt: '2026-12-20T12:00:00Z' },
      ],
    }
  }) as never
  const apps = await listConnectedApps(call)

  assert.ok(connectedAppsOffered(apps))
  assert.equal(apps?.tools?.[0]?.destination, 'localhost')
  await revokeConnectedApp(apps?.tools?.[0]?.id, call)
  assert.equal(paths.at(-1), 'DELETE /auth/mcp-connections/mcp_abc')
  await assert.rejects(revokeConnectedApp('legacy:mcp_../sessions', call), /Invalid connection id/)
})
