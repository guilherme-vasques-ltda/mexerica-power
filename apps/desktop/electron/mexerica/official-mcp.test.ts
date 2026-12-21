import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const calls: { method: string; route: string; body?: unknown }[] = []
let reply = (_route: string, _method: string): unknown => ({})

mock.module('../atlas/client.ts', {
  namedExports: {
    call: async (...args: unknown[]) => {
      const [method, route, body] = args as [string, string, unknown]

      calls.push({ method, route, body })

      return reply(route, method)
    },
  },
})

let session = new AbortController()

mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({ token: 't', api: 'https://api.test', signal: session.signal }),
  },
})

const flow = await import('./official-mcp.ts')
const { appLink } = await import('../../../backend/src/mexerica/app-link.ts')

const atlasError = (code: string) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message: 'x' })}`)
const view = {
  provider: 'titanos',
  status: 'active',
  scopes: ['read'],
  botIds: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
}
const back = (query: string) => `${appLink('official-mcp-callback')}?${query}`
const AUTHORIZE: Record<string, string> = {
  titanos: 'https://www.titanos.com.br/api/mcp/oauth/authorize?client_id=fixture',
  otto: 'https://otto.doti.gg/oauth/mcp/authorize?client_id=fixture',
  visor: 'https://dashboard.visorfinance.app/oauth/authorize?client_id=fixture',
  helium10:
    'https://members.helium10.com/authhub/api/scenarios/mcp/oauth2/authorize?client_id=fixture',
}

test('happy path: start keeps the initiator here, the return completes with it', async () => {
  session = new AbortController()
  calls.length = 0
  reply = (route) => (route.endsWith('/start') ? { authorizeUrl: AUTHORIZE.titanos } : view)

  assert.equal(await flow.startOfficialMcp('team1', 'titanos'), AUTHORIZE.titanos)
  const start = calls[0]
  const { initiator } = start.body as { initiator: string }

  assert.equal(start.route, '/teams/team1/official-mcp/titanos/start')
  assert.match(initiator, /^[A-Za-z0-9_-]{32,128}$/u)
  assert.equal('acceptBroad' in (start.body as object), false)
  assert.equal(flow.isOfficialMcpUrl(back('state=s&code=c&provider=titanos')), true)
  const result = await flow.completeOfficialMcpUrl(back('state=s&code=c&provider=titanos'))

  assert.deepEqual(calls[1], {
    method: 'POST',
    route: '/teams/team1/official-mcp/titanos/complete',
    body: { state: 's', code: 'c', initiator },
  })
  assert.ok(result && 'connection' in result)
  assert.equal(result.teamId, 'team1')
  // The sign-in is finished once: a second return finds nothing here.
  const again = await flow.completeOfficialMcpUrl(back('state=s&code=c&provider=titanos'))

  assert.deepEqual(again, { provider: 'titanos', error: 'official_mcp_not_found' })
  assert.equal(calls.length, 2)
})

test('each sign-in draws a new initiator, and a broad-only one sends the acceptance', async () => {
  session = new AbortController()
  calls.length = 0
  reply = () => ({ authorizeUrl: AUTHORIZE.helium10 })
  await flow.startOfficialMcp('team1', 'helium10', true)
  await flow.startOfficialMcp('team1', 'helium10', true)
  const [a, b] = calls.map(({ body }) => body as { initiator: string; acceptBroad?: boolean })

  assert.equal(a.acceptBroad, true)
  assert.notEqual(a.initiator, b.initiator)
})

test('the local-only Keepa screen cannot start a sign-in through Electron', async () => {
  calls.length = 0
  await assert.rejects(flow.startOfficialMcp('team1', 'keepa'), /official_mcp_unavailable/u)
  assert.equal(calls.length, 0)
})

test('a return this instance did not start never reaches the server', async () => {
  session = new AbortController()
  calls.length = 0
  const result = await flow.completeOfficialMcpUrl(back('state=s&code=c&provider=visor'))

  assert.deepEqual(result, { provider: 'visor', error: 'official_mcp_not_found' })
  assert.equal(calls.length, 0)
  assert.equal(flow.isOfficialMcpUrl(`${appLink('composio-connection')}?state=s`), false)
  assert.equal(
    await flow.completeOfficialMcpUrl('https://evil.example/official-mcp-callback'),
    null,
  )
})

test('an error return or a refused completion ends the sign-in with its code', async () => {
  session = new AbortController()
  calls.length = 0
  reply = () => ({ authorizeUrl: AUTHORIZE.otto })
  await flow.startOfficialMcp('team1', 'otto')
  const denied = await flow.completeOfficialMcpUrl(back('error=access_denied&provider=otto'))

  assert.deepEqual(denied, { teamId: 'team1', provider: 'otto', error: 'access_denied' })
  await flow.startOfficialMcp('team1', 'otto')
  reply = () => {
    throw atlasError('official_mcp_not_ready')
  }
  const refused = await flow.completeOfficialMcpUrl(back('state=s&code=c&provider=otto'))

  assert.deepEqual(refused, { teamId: 'team1', provider: 'otto', error: 'official_mcp_not_ready' })
})

test('a sign-in from an account that signed out is dropped', async () => {
  session = new AbortController()
  reply = () => ({ authorizeUrl: AUTHORIZE.visor })
  await flow.startOfficialMcp('team1', 'visor')
  session.abort()
  calls.length = 0
  const result = await flow.completeOfficialMcpUrl(back('state=s&code=c&provider=visor'))

  assert.deepEqual(result, { provider: 'visor', error: 'official_mcp_not_found' })
  assert.equal(calls.length, 0)
})

test('a start answer that is not an https page is refused, and nothing waits', async () => {
  session = new AbortController()
  reply = () => ({ authorizeUrl: 'http://provider.example/authorize' })
  await assert.rejects(flow.startOfficialMcp('team1', 'higgsfield', true))
  await assert.rejects(flow.startOfficialMcp('team1', 'not-a-provider'))
})

test('an older server (404) lists nothing; another failure still throws', async () => {
  reply = () => {
    throw atlasError('route_not_found')
  }
  assert.equal(await flow.listOfficialMcp('team1'), null)
  reply = () => {
    throw atlasError('internal_error')
  }
  await assert.rejects(flow.listOfficialMcp('team1'))
  reply = () => ({
    version: 1,
    providers: [{ id: 'otto', name: 'Otto Doti', available: true, broadOnly: false }],
  })
  assert.equal((await flow.listOfficialMcp('team1'))?.[0].id, 'otto')
})

test('disconnect passes revoked=false on', async () => {
  calls.length = 0
  reply = () => ({ revoked: false })
  assert.deepEqual(await flow.disconnectOfficialMcp('team1', 'titanos'), { revoked: false })
  assert.equal(calls[0].route, '/teams/team1/official-mcp/titanos')
})

test("a sign-in page off the provider's own host is not opened", async () => {
  reply = () => ({ authorizeUrl: AUTHORIZE.otto })
  await assert.rejects(flow.startOfficialMcp('team1', 'titanos'))
})

const ACCOUNT = 'a'.repeat(24)

test('another account or one again is named in the start; nothing else is sent', async () => {
  calls.length = 0
  reply = () => ({ authorizeUrl: AUTHORIZE.titanos })
  await flow.startOfficialMcp('team1', 'titanos', undefined, { add: true })
  await flow.startOfficialMcp('team1', 'titanos', undefined, { connection: ACCOUNT })
  assert.equal((calls[0].body as { add?: unknown }).add, true)
  assert.equal((calls[1].body as { connection?: unknown }).connection, ACCOUNT)
  await assert.rejects(flow.startOfficialMcp('team1', 'titanos', undefined, { connection: '../x' }))
  assert.equal(calls.length, 2)
})

test('rename, one Bot and one account go to that account only', async () => {
  calls.length = 0
  reply = (_route, method) =>
    method === 'DELETE' && _route.endsWith(ACCOUNT)
      ? { revoked: true }
      : { ...view, id: ACCOUNT, name: 'Loja Sul' }
  const base = `/teams/team1/official-mcp/titanos/connections/${ACCOUNT}`

  assert.equal(
    (await flow.renameOfficialMcpAccount('team1', 'titanos', ACCOUNT, 'Loja Sul')).name,
    'Loja Sul',
  )
  await flow.setOfficialMcpAccountBot('team1', 'titanos', ACCOUNT, 'bot 1', true)
  await flow.setOfficialMcpAccountBot('team1', 'titanos', ACCOUNT, 'bot 1', false)
  assert.deepEqual(await flow.disconnectOfficialMcpAccount('team1', 'titanos', ACCOUNT), {
    revoked: true,
  })
  assert.deepEqual(
    calls.map(({ method, route, body }) => [method, route, body]),
    [
      ['PATCH', base, { name: 'Loja Sul' }],
      ['PUT', `${base}/bots/bot%201`, undefined],
      ['DELETE', `${base}/bots/bot%201`, undefined],
      ['DELETE', base, undefined],
    ],
  )
  await assert.rejects(flow.renameOfficialMcpAccount('team1', 'titanos', 'x', null))
  await assert.rejects(flow.setOfficialMcpAccountBot('team1', 'nope', ACCOUNT, 'b', true))
})
