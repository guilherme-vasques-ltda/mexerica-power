import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseCatalogCapabilities } from './contract.ts'
import {
  canMakePrivate,
  parseShareRequests,
  parseTeamConnections,
  reconnectTarget,
  teamConnectionError,
  teamScreens,
  teamUnavailable,
} from './team-contract.ts'

const apiError = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message: 'x' })}`)

const current = { composioCatalog: true, composioConnections: true }

test('an older server, or one without the announcements, shows no team screen', () => {
  for (const body of [
    undefined,
    {},
    current,
    { ...current, composioShareRequests: 1 },
    { composioCatalog: true, composioTeamConnections: 1, composioShareRequests: 1 },
    { ...current, composioTeamConnections: 2, composioShareRequests: 1 },
    { ...current, composioTeamConnections: true },
  ]) {
    const caps = parseCatalogCapabilities(body)

    assert.equal(caps.teamConnections, undefined)
    assert.equal(caps.shareRequests, undefined)
    assert.deepEqual(teamScreens(caps), { team: false, shares: false })
  }
  assert.deepEqual(teamScreens(undefined), { team: false, shares: false })
})

test('team connections and share requests show only as announced', () => {
  assert.deepEqual(
    teamScreens(parseCatalogCapabilities({ ...current, composioTeamConnections: 1 })),
    { team: true, shares: false },
  )
  assert.deepEqual(
    teamScreens(
      parseCatalogCapabilities({
        ...current,
        composioTeamConnections: 1,
        composioShareRequests: 1,
      }),
    ),
    { team: true, shares: true },
  )
})

const row = {
  id: 'c1',
  toolkit: 'gmail',
  serviceName: 'Composio Gmail',
  status: 'active',
  displayName: 'Gmail 1',
  name: null,
  number: 1,
  space: 'team',
}

test('an administrator reads the list and its revision; a member reads neither', () => {
  const [admin, orphan, member] = parseTeamConnections({
    version: 1,
    connections: [
      { ...row, memberAllowList: ['u1', 7, 'u2'], listRevision: 3, authorizedBy: 'u9' },
      {
        ...row,
        id: 'c2',
        memberAllowList: [],
        listRevision: 0,
        authorizedBy: null,
        orphanedAt: '2026-12-01T00:00:00.000Z',
      },
      { ...row, id: 'c3' },
    ],
  })!

  assert.deepEqual(admin?.admin, {
    memberAllowList: ['u1', 'u2'],
    listRevision: 3,
    authorizedBy: 'u9',
  })
  assert.equal(admin?.stopped, false)
  assert.equal(admin?.serviceName.includes('Composio'), false)
  assert.equal(orphan?.stopped, true)
  assert.equal(member?.admin, undefined)
  assert.equal(parseTeamConnections({ version: 2, connections: [row] }), null)
})

test('a request carries the account, the requester and the name and number it will take', () => {
  const request = {
    connectionId: 'c1',
    requestedBy: 'u1',
    createdAt: '2026-12-01T00:00:00.000Z',
    toolkit: 'gmail',
    serviceName: 'Gmail',
    identity: 'person@example.test',
    preview: { name: 'Mail', number: 4, displayName: 'Mail', nameAvailable: false, revision: 7 },
  }
  const [parsed] = parseShareRequests({ version: 1, requests: [request, { connectionId: 'x' }] })!

  assert.equal(parsed?.identity, 'person@example.test')
  assert.deepEqual(parsed?.preview, request.preview)
  assert.equal(parseShareRequests({ version: 2, requests: [request] }), null)
  assert.deepEqual(parseShareRequests({ version: 1, requests: [{ ...request, preview: {} }] }), [])
})

test('every documented refusal becomes a hand-written reason', () => {
  assert.equal(teamConnectionError(apiError('composio_team_list_changed')), 'list_changed')
  assert.equal(teamConnectionError(apiError('composio_team_member_unknown')), 'member_unknown')
  assert.equal(teamConnectionError(apiError('connection_name_unavailable')), 'name_unavailable')
  assert.equal(teamConnectionError(apiError('connection_names_changed')), 'changed')
  assert.equal(teamConnectionError(apiError('composio_connection_limit')), 'limit')
  assert.equal(teamConnectionError(apiError('forbidden')), 'forbidden')
  assert.equal(teamConnectionError(apiError('connection_not_found')), 'gone')
  assert.equal(teamConnectionError(apiError('composio_share_requests_disabled')), 'unavailable')
  assert.equal(teamConnectionError(new Error('network')), 'failed')
  assert.equal(teamUnavailable(apiError('composio_team_connections_disabled')), true)
  assert.equal(teamUnavailable(apiError('route_not_found')), true)
  assert.equal(teamUnavailable(apiError('forbidden')), false)
})

const servers = {
  old: current,
  mep218: { ...current, composioTeamConnections: 1, composioShareRequests: 1 },
  owned: {
    ...current,
    composioTeamConnections: 1,
    composioShareRequests: 1,
    composioTeamOwnership: 1,
    composioTeamReconnect: 1,
  },
}

test('ownership and reconnect in place are read only as announced, under team connections', () => {
  for (const body of [
    servers.old,
    servers.mep218,
    { ...current, composioTeamOwnership: 1, composioTeamReconnect: 1 },
    { ...servers.mep218, composioTeamOwnership: 2, composioTeamReconnect: true },
  ]) {
    const caps = parseCatalogCapabilities(body)

    assert.equal(caps.teamOwnership, undefined)
    assert.equal(caps.teamReconnect, undefined)
  }
  const caps = parseCatalogCapabilities(servers.owned)

  assert.equal(caps.teamOwnership, true)
  assert.equal(caps.teamReconnect, true)
})

test('who shared it reads false when an older server sends nothing, or anything but true', () => {
  const [plain, shared, odd] = parseTeamConnections({
    version: 1,
    connections: [
      row,
      { ...row, id: 'c2', viewerIsOwner: true, fromShare: true },
      { ...row, id: 'c3', viewerIsOwner: 'yes', fromShare: 1 },
    ],
  })!

  assert.deepEqual([plain?.viewerIsOwner, plain?.fromShare], [false, false])
  assert.deepEqual([shared?.viewerIsOwner, shared?.fromShare], [true, true])
  assert.deepEqual([odd?.viewerIsOwner, odd?.fromShare], [false, false])
})

test('"Make private" is for whoever shared it only on a server that announces ownership', () => {
  const [plain, owned, sharedByOther, stopped] = parseTeamConnections({
    version: 1,
    connections: [
      row,
      { ...row, id: 'c2', viewerIsOwner: true, fromShare: true },
      { ...row, id: 'c3', viewerIsOwner: false, fromShare: true },
      {
        ...row,
        id: 'c4',
        viewerIsOwner: true,
        fromShare: true,
        orphanedAt: '2026-12-01T00:00:00.000Z',
      },
    ],
  })!
  const old = parseCatalogCapabilities(servers.old)
  const mep218 = parseCatalogCapabilities(servers.mep218)
  const ownedCaps = parseCatalogCapabilities(servers.owned)

  for (const connection of [plain!, owned!, sharedByOther!]) {
    assert.equal(canMakePrivate(connection, old), false)
    assert.equal(canMakePrivate(connection, mep218), true)
  }
  assert.equal(canMakePrivate(plain!, ownedCaps), false)
  assert.equal(canMakePrivate(owned!, ownedCaps), true)
  assert.equal(canMakePrivate(sharedByOther!, ownedCaps), false)
  assert.equal(canMakePrivate(stopped!, ownedCaps), false)
  assert.equal(canMakePrivate(stopped!, mep218), false)
})

test('Reconnect names the same connection only on a server that reconnects in place', () => {
  const [connection] = parseTeamConnections({ version: 1, connections: [row] })!

  assert.equal(reconnectTarget(connection!, parseCatalogCapabilities(servers.old)), undefined)
  assert.equal(reconnectTarget(connection!, parseCatalogCapabilities(servers.mep218)), undefined)
  assert.equal(reconnectTarget(connection!, parseCatalogCapabilities(servers.owned)), 'c1')
  assert.equal(reconnectTarget(connection!, undefined), undefined)
})
