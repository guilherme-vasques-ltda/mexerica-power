import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  connectionNamePath,
  connectionNameServices,
  connectionNamesUnavailable,
  connectionRenameError,
  groupBindings,
  namedLabel,
  parseConnectionNames,
} from './connection-names.ts'

const failure = (code: string, message: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message })}`)

// The body the server's names API (version 1) answers with: one named, one numbered, one alone.
const serverV1 = {
  version: 1,
  connections: [
    { id: 'a1', displayName: 'Trabalho', name: 'Trabalho', number: 1, revision: 2, editable: true },
    { id: 'a2', displayName: 'Linear 2', name: null, number: 2, revision: 0, editable: true },
    { id: 'a3', displayName: 'acme', name: null, number: null, revision: 0, editable: false },
  ],
}

test('new Desktop reads names and numbers of a server with the names API', () => {
  assert.deepEqual(parseConnectionNames(serverV1), serverV1.connections)
})

test('new Desktop keeps the old label with an old, self-hosted or switched-off server', () => {
  assert.equal(connectionNamesUnavailable(failure('route_not_found', 'No route')), true)
  assert.equal(connectionNamesUnavailable(failure('not_found', 'Route GET /x not found')), true)
  assert.equal(
    connectionNamesUnavailable(
      failure('connection_names_disabled', 'Connection names are not enabled'),
    ),
    true,
  )
  assert.equal(connectionNamesUnavailable(failure('forbidden', 'Administrators only')), true)
  assert.equal(connectionNamesUnavailable(failure('internal_error', 'Boom')), false)
  assert.equal(connectionNamesUnavailable(new Error('network down')), false)
})

test('a newer server version or a broken body shows the old label instead of failing', () => {
  assert.equal(parseConnectionNames({ version: 2, connections: serverV1.connections }), null)
  assert.equal(parseConnectionNames({ version: 1 }), null)
  assert.equal(parseConnectionNames(null), null)
  assert.equal(parseConnectionNames('nope'), null)
})

test('fields a later server adds are ignored and bad rows are dropped, never shown', () => {
  const rows = parseConnectionNames({
    version: 1,
    space: 'team',
    connections: [
      { ...serverV1.connections[0], provider: 'extra' },
      { id: 'bad', displayName: '', name: null, number: null, revision: 0, editable: true },
      { id: 'bad2', displayName: 'X', name: null, number: 0, revision: 0, editable: true },
      { id: 'bad3', displayName: 'X', name: null, number: null, revision: -1, editable: true },
      { id: 'bad4', displayName: 'X', name: 3, number: null, revision: 0, editable: true },
    ],
  })

  assert.deepEqual(rows, [serverV1.connections[0]])
})

test('requests go to the server routes of each kind of connection', () => {
  assert.equal(
    connectionNamePath({ kind: 'personal', service: 'linear' }),
    '/personal-credentials/connection-names/linear',
  )
  assert.equal(
    connectionNamePath({ kind: 'team', teamId: 't 1', service: 'uptime-kuma', space: 'team' }),
    '/teams/t%201/connection-names/uptime-kuma',
  )
  assert.equal(
    connectionNamePath({ kind: 'team', teamId: 't1', service: 'trello', space: 'mine' }),
    '/teams/t1/connection-names/trello?space=mine',
  )
  assert.equal(connectionNamePath({ kind: 'mcp', teamId: 't1' }), '/teams/t1/mcp-connection-names')
  assert.throws(() => connectionNamePath({ kind: 'personal', service: '../x' }))
})

test('every connector maps to an open connection type, not a fixed list', () => {
  assert.deepEqual(connectionNameServices('some-new-service'), ['some-new-service'])
  assert.deepEqual(connectionNameServices('onprem-k8s'), ['onprem'])
  assert.deepEqual(connectionNameServices('mongodb'), [
    'database-mongodb',
    'database-postgresql',
    'database-mysql',
    'database-cloudflare-d1',
  ])
  assert.deepEqual(connectionNameServices('bad/slug'), [])
})

test('rename refusals from the server become hand-written messages', () => {
  assert.equal(
    connectionRenameError(failure('connection_name_unavailable', 'taken')),
    'unavailable',
  )
  assert.equal(connectionRenameError(failure('invalid_connection_name', 'bad')), 'invalid')
  assert.equal(connectionRenameError(failure('connection_name_changed', 'stale')), 'stale')
  assert.equal(connectionRenameError(failure('connection_identity_changed', 'stale')), 'stale')
  assert.equal(connectionRenameError(failure('internal_error', 'x')), undefined)
})

test('without names from the server the screen keeps the label it always showed', () => {
  assert.equal(namedLabel('acme-workspace', undefined), 'acme-workspace')
  assert.equal(namedLabel('acme', { displayName: 'acme' }), 'acme')
  assert.equal(
    namedLabel('acme-workspace', { displayName: 'Linear 2' }),
    'Linear 2 · acme-workspace',
  )
})

test('a screen entry keeps every binding behind it, so grouped accounts can rename each one', () => {
  const grouped = groupBindings([
    { screen: '111', binding: 'role-a' },
    { screen: '222', binding: 'role-b' },
    { screen: '111', binding: 'role-c' },
  ])

  assert.deepEqual(grouped.get('111'), ['role-a', 'role-c'])
  assert.deepEqual(grouped.get('222'), ['role-b'])
  assert.equal(grouped.get('333'), undefined)
})
