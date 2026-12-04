import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  catalogConnectError,
  catalogNameService,
  catalogUnavailable,
  isComposioConnectLink,
  parseCatalogCapabilities,
  parseCatalogConnections,
  parseCatalogPage,
} from './contract.ts'

const failure = (code: string, message: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message })}`)

test('the catalog shows only when the server announces it', () => {
  assert.deepEqual(parseCatalogCapabilities({ composioCatalog: true, composioConnections: true }), {
    catalog: true,
    connections: true,
  })
  assert.deepEqual(parseCatalogCapabilities({ composioCatalog: true }), {
    catalog: true,
    connections: false,
  })
  assert.deepEqual(parseCatalogCapabilities({}), { catalog: false, connections: false })
  assert.deepEqual(parseCatalogCapabilities({ composioConnections: true }), {
    catalog: false,
    connections: false,
  })
  assert.deepEqual(parseCatalogCapabilities(null), { catalog: false, connections: false })
})

test('an old server, the flag off or a bot token hides the catalog without an error', () => {
  for (const code of [
    'route_not_found',
    'not_found',
    'composio_catalog_disabled',
    'composio_connections_disabled',
    'session_required',
  ]) {
    assert.equal(catalogUnavailable(failure(code, 'x')), true, code)
  }
  assert.equal(catalogUnavailable(failure('composio_catalog_unavailable', 'x')), false)
  assert.equal(catalogUnavailable(new Error('offline')), false)
})

test('services keep the three states; unknown ones and unsafe logos are dropped', () => {
  const page = parseCatalogPage({
    items: [
      {
        slug: 'notes_app',
        name: 'Notes',
        description: 'Notes',
        logoUrl: 'https://logos.example/n.png',
        authState: 'composio_managed',
        extra: true,
      },
      {
        slug: 'k',
        name: 'K',
        description: '',
        logoUrl: 'http://x/y.png',
        authState: 'personal_key',
      },
      { slug: 's', name: 'S', description: '', logoUrl: null, authState: 'needs_setup' },
      { slug: 'z', name: 'Z', description: '', logoUrl: null, authState: 'future_state' },
      { slug: 'Bad Slug', name: 'B', description: '', logoUrl: null, authState: 'needs_setup' },
    ],
    nextCursor: 'abc',
  })

  assert.deepEqual(
    page.items.map(({ slug, authState, logoUrl }) => [slug, authState, logoUrl]),
    [
      ['notes_app', 'composio_managed', 'https://logos.example/n.png'],
      ['k', 'personal_key', null],
      ['s', 'needs_setup', null],
    ],
  )
  assert.equal(page.nextCursor, 'abc')
  assert.deepEqual(parseCatalogPage(undefined), { items: [], nextCursor: null })
})

test('the connection list reads version 1 with name and number; other versions show nothing', () => {
  const v1 = {
    version: 1,
    connections: [
      {
        id: 'c1',
        toolkit: 'notes_app',
        serviceName: 'Notes',
        identity: 'someone',
        status: 'active',
        createdAt: '2026-12-04T00:00:00.000Z',
        displayName: 'Notes 1',
        name: null,
        number: 1,
      },
      {
        id: 'c2',
        toolkit: 'notes_app',
        serviceName: 'Notes',
        status: 'needs_reconnect',
        displayName: 'Trabalho',
        name: 'Trabalho',
        number: 2,
      },
      { id: 'c3', toolkit: 'notes_app', serviceName: 'Notes', status: 'gone', displayName: 'x' },
    ],
  }

  assert.deepEqual(parseCatalogConnections(v1), [
    {
      id: 'c1',
      toolkit: 'notes_app',
      serviceName: 'Notes',
      status: 'active',
      displayName: 'Notes 1',
      name: null,
      number: 1,
    },
    {
      id: 'c2',
      toolkit: 'notes_app',
      serviceName: 'Notes',
      status: 'needs_reconnect',
      displayName: 'Trabalho',
      name: 'Trabalho',
      number: 2,
    },
  ])
  assert.equal(parseCatalogConnections({ ...v1, version: 2 }), null)
  assert.equal(parseCatalogConnections({}), null)
})

test('the browser opens only the Composio connect page over https', () => {
  assert.equal(isComposioConnectLink('https://connect.composio.dev/link/abc'), true)
  assert.equal(isComposioConnectLink('http://connect.composio.dev/link/abc'), false)
  assert.equal(isComposioConnectLink('https://connect.composio.dev.evil.example/link'), false)
  assert.equal(isComposioConnectLink('https://user@connect.composio.dev/link'), false)
  assert.equal(isComposioConnectLink('https://connect.composio.dev:8443/link'), false)
  assert.equal(isComposioConnectLink('not a url'), false)
})

test('catalog connections share the names API with every other connection type', () => {
  assert.equal(catalogNameService('notes_app'), 'composio-notes_app')
})

test('connection errors from the server become hand-written messages', () => {
  assert.equal(catalogConnectError('composio_identity_mismatch'), 'other_account')
  assert.equal(catalogConnectError('access_denied'), 'cancelled')
  assert.equal(catalogConnectError('composio_service_needs_setup'), 'needs_setup')
  assert.equal(catalogConnectError('something_new'), 'failed')
  assert.equal(catalogConnectError(undefined), 'failed')
})
