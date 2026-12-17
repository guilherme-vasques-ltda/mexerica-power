import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  catalogConnectError,
  catalogNameService,
  catalogStartRoute,
  catalogUnavailable,
  isComposioConnectLink,
  parseCatalogCapabilities,
  parseCatalogConnections,
  parseCatalogPage,
  setupRequestError,
} from './contract.ts'
import { withoutMovedCopies } from './moved-copies.ts'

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

test('the whole catalog in one list is used only when the server announces it with the catalog', () => {
  assert.equal(
    parseCatalogCapabilities({ composioCatalog: true, composioCatalogIndex: 1 }).index,
    true,
  )
  assert.equal(parseCatalogCapabilities({ composioCatalog: true }).index, undefined)
  assert.equal(parseCatalogCapabilities({ composioCatalogIndex: 1 }).index, undefined)
  assert.equal(
    parseCatalogCapabilities({ composioCatalog: true, composioCatalogIndex: true }).index,
    undefined,
  )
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
      identity: 'someone',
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

test('key services and setup requests need the capability: absent, or without connections, it stays off', () => {
  const base = { composioCatalog: true, composioConnections: true }

  assert.equal(parseCatalogCapabilities(base).genericKeys, undefined)
  assert.equal(
    parseCatalogCapabilities({ ...base, composioGenericKeys: 'yes' }).genericKeys,
    undefined,
  )
  assert.equal(
    parseCatalogCapabilities({ composioCatalog: true, composioGenericKeys: true }).genericKeys,
    undefined,
  )
  assert.equal(parseCatalogCapabilities({ ...base, composioGenericKeys: true }).genericKeys, true)
})

test('a key service starts only on a server that announced key services', () => {
  const announced = parseCatalogCapabilities({
    composioCatalog: true,
    composioConnections: true,
    composioGenericKeys: true,
  })
  const old = parseCatalogCapabilities({ composioCatalog: true, composioConnections: true })

  assert.equal(
    catalogStartRoute('tavily', announced, undefined, 'personal_key'),
    'start-personal-key',
  )
  assert.equal(catalogStartRoute('tavily', old, undefined, 'personal_key'), null)
  assert.equal(catalogStartRoute('tavily', announced, undefined, 'composio_managed'), 'start')
  assert.equal(catalogStartRoute('tavily', announced), 'start')
  assert.equal(catalogStartRoute('posthog', announced, undefined, 'personal_key'), null)
  assert.equal(catalogStartRoute('../x', announced, undefined, 'personal_key'), null)
})

test('only a true "already requested" mark is kept on a service', () => {
  const row = (extra: object) => ({
    slug: 'zoho',
    name: 'Zoho',
    description: '',
    logoUrl: null,
    authState: 'needs_setup',
    ...extra,
  })
  const page = parseCatalogPage({
    items: [row({ setupRequested: true }), row({ setupRequested: 'yes' }), row({})],
  })

  assert.deepEqual(
    page.items.map((item) => item.setupRequested),
    [true, undefined, undefined],
  )
})

test('a connection made with the own key is marked so it reconnects through the key flow', () => {
  const row = (extra: object) => ({
    id: 'c1',
    toolkit: 'tavily',
    serviceName: 'Tavily',
    status: 'needs_reconnect',
    displayName: 'Tavily 1',
    name: null,
    number: 1,
    ...extra,
  })
  const parsed = parseCatalogConnections({
    version: 1,
    connections: [row({ key: true }), row({ key: 'yes' }), row({})],
  })

  assert.deepEqual(
    parsed?.map((connection) => connection.key),
    [true, undefined, undefined],
  )
})

test('setup request errors become a short reason the app words itself', () => {
  assert.equal(setupRequestError('composio_setup_request_limit'), 'limit')
  assert.equal(setupRequestError('composio_setup_not_needed'), 'not_needed')
  assert.equal(setupRequestError('composio_setup_requests_disabled'), 'unavailable')
  assert.equal(setupRequestError('something_else'), 'failed')
  assert.equal(setupRequestError(undefined), 'failed')
  assert.equal(setupRequestError('toString'), 'failed')
})

test('a row says whether it can go to the team; an older server says nothing, and the app offers it', () => {
  const row = (extra: object) => ({
    id: 'c1',
    toolkit: 'gmail',
    serviceName: 'Gmail',
    status: 'active',
    displayName: 'Gmail 1',
    name: null,
    number: 1,
    ...extra,
  })
  const parsed = parseCatalogConnections({
    version: 1,
    connections: [
      row({ shareable: false, identity: 'ana@example.test' }),
      row({ shareable: true, identity: null }),
      row({ shareable: 'no', identity: '  ' }),
    ],
  })

  assert.deepEqual(
    parsed?.map(({ shareable, identity }) => [shareable, identity]),
    [
      [false, 'ana@example.test'],
      [true, undefined],
      [undefined, undefined],
    ],
  )
})

test('a moved Google row names its older record, and that direct account is listed once (MEP-297)', () => {
  const older = 'a'.repeat(24)
  const row = (extra: object) => ({
    id: 'c1',
    toolkit: 'gmail',
    serviceName: 'Gmail',
    status: 'active',
    displayName: 'Trabalho',
    name: 'Trabalho',
    number: null,
    ...extra,
  })
  const parsed = parseCatalogConnections({
    version: 1,
    connections: [row({ olderRecord: older }), row({ olderRecord: 'personal:x' }), row({})],
  })!
  const direct = [{ id: older }, { id: 'b'.repeat(24) }]

  assert.deepEqual(
    parsed.map(({ olderRecord }) => olderRecord),
    [older, undefined, undefined],
  )
  assert.deepEqual(withoutMovedCopies(direct, parsed), [{ id: 'b'.repeat(24) }])
  // An older server names no origin: every direct account stays, as before.
  assert.deepEqual(withoutMovedCopies(direct, parsed.slice(1)), direct)
})
