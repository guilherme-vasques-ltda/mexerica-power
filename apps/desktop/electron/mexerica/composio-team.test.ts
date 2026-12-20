import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const calls: { method: string; route: string; body?: unknown }[] = []
let capabilitiesReply: unknown
let server: 'old' | 'new' = 'old'

const apiError = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message: 'x' })}`)

mock.module('../atlas/client.ts', {
  namedExports: {
    call: async (method: string, route: string, body?: unknown) => {
      calls.push({ method, route, body })
      if (route.endsWith('/capabilities')) {
        if (capabilitiesReply === undefined) throw apiError('route_not_found')

        return capabilitiesReply
      }
      if (server === 'old') throw apiError('route_not_found')
      if (route.endsWith('/team/start')) {
        return { state: 'team-state', authorizeUrl: 'https://connect.composio.dev/link/t' }
      }
      if (route.endsWith('/team/complete')) {
        return {
          id: 'c1',
          toolkit: 'gmail',
          serviceName: 'Gmail',
          status: 'active',
          displayName: 'Gmail 1',
          name: null,
          number: 1,
          memberAllowList: [],
          listRevision: 0,
          authorizedBy: 'u1',
        }
      }
      if (route.endsWith('/team')) return { version: 1, connections: [] }
      if (route.endsWith('/team/requests') && method === 'GET') return { version: 1, requests: [] }
      if (route.endsWith('/members')) {
        if ((body as { listRevision: number }).listRevision !== 2) {
          throw apiError('composio_team_list_changed')
        }

        return {}
      }

      return {}
    },
  },
})

mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({
      token: 't',
      api: 'https://api.test',
      signal: new AbortController().signal,
    }),
  },
})

const team = await import('./composio-team.ts')
const flow = await import('./composio-connections.ts')

test('an old server answers 404: the team lists read as none, with no error', async () => {
  server = 'old'
  assert.equal(await team.listTeamConnections('team1'), null)
  assert.equal(await team.listShareRequests('team1'), null)
})

test('without the announcement no team connection starts, and nothing is posted', async () => {
  server = 'new'
  capabilitiesReply = { composioCatalog: true, composioConnections: true }
  const before = calls.length

  await assert.rejects(flow.startCatalogConnection('team1', 'gmail', undefined, undefined, 'team'))
  assert.ok(calls.slice(before).every(({ method }) => method === 'GET'))
})

test('with the announcement, a team connection starts and finishes under /team', async () => {
  server = 'new'
  capabilitiesReply = {
    composioCatalog: true,
    composioConnections: true,
    composioTeamConnections: 1,
  }
  const url = await flow.startCatalogConnection('team1', 'gmail', undefined, undefined, 'team')

  assert.equal(url, 'https://connect.composio.dev/link/t')
  assert.deepEqual(calls.at(-1), {
    method: 'POST',
    route: '/teams/team1/composio-connections/team/start',
    body: { toolkit: 'gmail' },
  })
  const result = await flow.completeCatalogConnectionUrl(
    'mexerica://composio-connection?state=team-state&code=abc',
  )

  assert.equal(calls.at(-1)?.route, '/teams/team1/composio-connections/team/complete')
  assert.ok(result && 'connection' in result)
  capabilitiesReply = undefined
})

test('a Reconnect names the stopped connection only on a server that reconnects in place', async () => {
  server = 'new'
  const start = async () => {
    await flow.startCatalogConnection('team1', 'gmail', 'c9', undefined, 'team')

    return calls.at(-1)
  }

  capabilitiesReply = {
    composioCatalog: true,
    composioConnections: true,
    composioTeamConnections: 1,
  }
  assert.deepEqual((await start())?.body, { toolkit: 'gmail' })
  capabilitiesReply = {
    composioCatalog: true,
    composioConnections: true,
    composioTeamConnections: 1,
    composioTeamOwnership: 1,
    composioTeamReconnect: 1,
  }
  assert.deepEqual(await start(), {
    method: 'POST',
    route: '/teams/team1/composio-connections/team/start',
    body: { toolkit: 'gmail', reconnect: 'c9' },
  })
  capabilitiesReply = undefined
})

test('the inline team reconnect never creates another connection on an older server', async () => {
  server = 'new'
  capabilitiesReply = {
    composioCatalog: true,
    composioConnections: true,
    composioTeamConnections: 1,
  }
  const { connectCatalogInWindow } = await import('./catalog-in-window.ts')
  const before = calls.filter((call) => call.method === 'POST').length

  try {
    await assert.rejects(
      connectCatalogInWindow(
        'team1',
        'gmail',
        async () => assert.fail('unexpected window'),
        async () => {},
        'c9',
        'team',
      ),
      /cannot reconnect a team connection in place/,
    )
    assert.equal(calls.filter((call) => call.method === 'POST').length, before)
  } finally {
    capabilitiesReply = undefined
  }
})

test('the member list is saved against the revision read; a changed one is refused', async () => {
  server = 'new'
  await team.setTeamConnectionMembers('team1', 'c1', ['u1'], 2)
  assert.deepEqual(calls.at(-1), {
    method: 'PATCH',
    route: '/teams/team1/composio-connections/team/c1/members',
    body: { memberAllowList: ['u1'], listRevision: 2 },
  })
  await assert.rejects(
    team.setTeamConnectionMembers('team1', 'c1', ['u1'], 1),
    /composio_team_list_changed/,
  )
})

test('requests, approval, refusal and going back to private use their own routes', async () => {
  server = 'new'
  await team.requestShare('team1', 'c1')
  assert.deepEqual(calls.at(-1), {
    method: 'POST',
    route: '/teams/team1/composio-connections/team/requests',
    body: { id: 'c1' },
  })
  await team.approveShare('team1', 'c1', 5)
  assert.deepEqual(calls.at(-1)?.body, { revision: 5 })
  await team.approveShare('team1', 'c1', 5, 'Mail')
  assert.deepEqual(calls.at(-1), {
    method: 'POST',
    route: '/teams/team1/composio-connections/team/requests/c1/approve',
    body: { revision: 5, name: 'Mail' },
  })
  await team.declineShare('team1', 'c1')
  assert.deepEqual(calls.at(-1)?.method, 'DELETE')
  assert.equal(calls.at(-1)?.route, '/teams/team1/composio-connections/team/requests/c1')
  await team.unshareConnection('team1', 'c1')
  assert.equal(calls.at(-1)?.route, '/teams/team1/composio-connections/team/requests/c1/unshare')
  await team.removeTeamConnection('team1', 'c1')
  assert.deepEqual(calls.at(-1), {
    method: 'DELETE',
    route: '/teams/team1/composio-connections/team/c1',
    body: undefined,
  })
})
