import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const calls: { method: string; route: string; body?: unknown }[] = []
const followsRedirects: boolean[] = []
const opened: string[] = []
let completeReply: () => unknown = () => ({})
let startReply: unknown = {}
let capabilitiesReply: unknown

mock.module('../atlas/client.ts', {
  namedExports: {
    call: async (
      method: string,
      route: string,
      body?: unknown,
      opts?: { noRedirect?: boolean },
    ) => {
      calls.push({ method, route, body })
      followsRedirects.push(opts?.noRedirect !== true)
      if (route.endsWith('/capabilities') && capabilitiesReply !== undefined)
        return capabilitiesReply
      if (route.endsWith('/setup-requests')) return { requested: true }
      if (route.endsWith('/start')) return startReply
      if (route.endsWith('/start-personal-key') || route.endsWith('/start-project'))
        return startReply
      if (route.endsWith('/project')) return {}
      if (route.endsWith('/complete')) return completeReply()
      throw new Error(
        `__ATLAS_API_ERROR__${JSON.stringify({ code: 'route_not_found', message: 'x' })}`,
      )
    },
  },
})

let session = new AbortController()

mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({ token: 't', api: 'https://api.test', signal: session.signal }),
  },
})

const flow = await import('./composio-connections.ts')
const { connectCatalogInWindow } = await import('./catalog-in-window.ts')
const browser: string[] = []
const inWindow = (open: Parameters<typeof connectCatalogInWindow>[2], toolkit = 'notes_app') =>
  connectCatalogInWindow('team1', toolkit, open, async (url) => {
    browser.push(url)
  })

const connection = {
  id: 'c1',
  toolkit: 'notes_app',
  serviceName: 'Notes',
  status: 'active',
  displayName: 'Notes 1',
  name: null,
  number: 1,
}

test('restricted Desktop cards require live capabilities and use only specialized routes', async () => {
  session = new AbortController()
  const before = calls.length

  await assert.rejects(flow.startCatalogConnection('team1', 'brave_search'))
  assert.deepEqual(
    calls.slice(before).map(({ method }) => method),
    ['GET'],
  )
  const afterBrave = calls.length

  await assert.rejects(flow.startCatalogConnection('team1', 'posthog_mcp'))
  assert.ok(calls.slice(afterBrave).every(({ method }) => method === 'GET'))
  capabilitiesReply = {
    composioCatalog: true,
    composioConnections: true,
    composioProjectConnectors: true,
    composioHostedPersonalKey: ['brave_search', 'posthog'],
    composioBraveQuery: true,
  }
  startReply = {
    state: 'fixture-specialized',
    authorizeUrl: 'https://connect.composio.dev/link/fixture',
  }
  try {
    await flow.startCatalogConnection('team1', 'brave_search')
    assert.deepEqual(calls.at(-1), {
      method: 'POST',
      route: '/teams/team1/composio-connections/start-personal-key',
      body: { toolkit: 'brave_search' },
    })
    await flow.startCatalogConnection('team1', 'sentry')
    assert.equal(calls.at(-1)?.route, '/teams/team1/composio-connections/start-project')
    await flow.bindCatalogProject('team1', 'connection-fixture', {
      toolkit: 'posthog',
      projectId: '42',
      region: 'eu',
    })
    assert.deepEqual(calls.at(-1), {
      method: 'POST',
      route: '/teams/team1/composio-connections/connection-fixture/project',
      body: { toolkit: 'posthog', projectId: '42', region: 'eu' },
    })
    assert.equal(followsRedirects.slice(before).some(Boolean), false)
  } finally {
    flow.forgetCatalogConnection('fixture-specialized')
    capabilitiesReply = undefined
  }
})

test('an old server answers 404: no catalog, no connections, no error', async () => {
  assert.deepEqual(await flow.readCatalogCapabilities(), { catalog: false, connections: false })
  assert.equal(await flow.listCatalogConnections('team1'), null)
})

test('a link that is not the Composio connect page is never opened', async () => {
  startReply = { state: 's-bad', authorizeUrl: 'https://evil.example/connect' }
  await assert.rejects(flow.startCatalogConnection('team1', 'notes_app'))
  assert.deepEqual(opened, [])
})

test('the return finishes in the team that started it, with the code kept in main', async () => {
  startReply = { state: 's1', authorizeUrl: 'https://connect.composio.dev/link/x' }
  opened.push(await flow.startCatalogConnection('team1', 'notes_app'))
  assert.deepEqual(opened, ['https://connect.composio.dev/link/x'])
  completeReply = () => connection

  const result = await flow.completeCatalogConnectionUrl(
    'mexerica://composio-connection?state=s1&code=c-1',
  )

  assert.deepEqual(result, { state: 's1', teamId: 'team1', connection })
  assert.deepEqual(calls.at(-1), {
    method: 'POST',
    route: '/teams/team1/composio-connections/complete',
    body: { state: 's1', code: 'c-1' },
  })
  // Neither the start nor the one-time code may follow a redirect to another host.
  assert.deepEqual(followsRedirects.slice(-2), [false, false])
  // The same return again does nothing: the state is used up.
  assert.deepEqual(
    await flow.completeCatalogConnectionUrl('mexerica://composio-connection?state=s1&code=c-1'),
    { state: null, error: 'composio_connection_not_found' },
  )
})

test('a state this app did not start is ignored and calls nothing', async () => {
  const before = calls.length

  assert.deepEqual(
    await flow.completeCatalogConnectionUrl('mexerica://composio-connection?state=other&code=x'),
    { state: null, error: 'composio_connection_not_found' },
  )
  assert.equal(calls.length, before)
  assert.equal(await flow.completeCatalogConnectionUrl('mexerica://personal-credential?x=1'), null)
})

test('another account on reconnect waits for the member, then adds it as new', async () => {
  startReply = { state: 's2', authorizeUrl: 'https://connect.composio.dev/link/y' }
  await flow.startCatalogConnection('team1', 'notes_app', 'old1')
  completeReply = () => {
    throw new Error(
      `__ATLAS_API_ERROR__${JSON.stringify({ code: 'composio_identity_mismatch', message: 'x' })}`,
    )
  }

  assert.deepEqual(
    await flow.completeCatalogConnectionUrl('mexerica://composio-connection?state=s2&code=c-2'),
    { state: 's2', teamId: 'team1', error: 'composio_identity_mismatch' },
  )
  assert.deepEqual(flow.waitingCatalogConnections('team1'), [
    { state: 's2', toolkit: 'notes_app', reconnect: 'old1' },
  ])
  assert.deepEqual(flow.waitingCatalogConnections('team2'), [])
  const before = calls.length

  // The browser coming back again cannot use the code: only "keep as new" may.
  assert.equal(
    await flow.completeCatalogConnectionUrl('mexerica://composio-connection?state=s2&code=c-2'),
    null,
  )
  assert.equal(calls.length, before)
  completeReply = () => connection
  assert.deepEqual(await flow.completeCatalogConnectionAsNew('s2'), {
    state: 's2',
    teamId: 'team1',
    connection,
  })
  assert.deepEqual(calls.at(-1)?.body, { state: 's2', code: 'c-2', asNew: true })
})

test('a cancelled return forgets the flow', async () => {
  startReply = { state: 's3', authorizeUrl: 'https://connect.composio.dev/link/z' }
  await flow.startCatalogConnection('team1', 'notes_app')

  assert.deepEqual(
    await flow.completeCatalogConnectionUrl(
      'mexerica://composio-connection?state=s3&error=access_denied',
    ),
    { state: 's3', teamId: 'team1', error: 'access_denied' },
  )
  assert.deepEqual(await flow.completeCatalogConnectionAsNew('s3'), {
    state: 's3',
    error: 'composio_connection_not_found',
  })
})

test('two returns at once finish the flow once', async () => {
  startReply = { state: 's4', authorizeUrl: 'https://connect.composio.dev/link/w' }
  await flow.startCatalogConnection('team2', 'notes_app')
  completeReply = () => connection
  const before = calls.length
  const url = 'mexerica://composio-connection?state=s4&code=c-4'
  const [first, second] = await Promise.all([
    flow.completeCatalogConnectionUrl(url),
    flow.completeCatalogConnectionUrl(url),
  ])

  assert.deepEqual(first, { state: 's4', teamId: 'team2', connection })
  assert.equal(second, null)
  assert.equal(calls.length, before + 1)
})

test('a fresh flow cannot be finished as new before another account was found', async () => {
  startReply = { state: 's5', authorizeUrl: 'https://connect.composio.dev/link/v' }
  await flow.startCatalogConnection('team1', 'notes_app')
  const before = calls.length

  assert.deepEqual(await flow.completeCatalogConnectionAsNew('s5'), {
    state: 's5',
    error: 'composio_connection_not_found',
  })
  assert.equal(calls.length, before)
})

test('switching account drops the flow: no code goes to the new account', async () => {
  startReply = { state: 's6', authorizeUrl: 'https://connect.composio.dev/link/u' }
  await flow.startCatalogConnection('team1', 'notes_app')
  session.abort()
  session = new AbortController()
  const before = calls.length

  assert.deepEqual(
    await flow.completeCatalogConnectionUrl('mexerica://composio-connection?state=s6&code=c-6'),
    { state: null, error: 'composio_connection_not_found' },
  )
  assert.deepEqual(flow.waitingCatalogConnections('team1'), [])
  assert.equal(calls.length, before)
})

test('in the app window, the return finishes the flow; the window is handed only the checked link', async () => {
  startReply = { state: 's7', authorizeUrl: 'https://connect.composio.dev/link/w' }
  completeReply = () => connection
  const shown: string[] = []
  const result = await inWindow(async (url, isReturn) => {
    shown.push(url)
    assert.equal(isReturn('mexerica://composio-connection?state=s7&code=c-7'), true)
    assert.equal(isReturn('https://evil.example/?state=s7'), false)

    return { returned: 'mexerica://composio-connection?state=s7&code=c-7' }
  })

  assert.deepEqual(shown, ['https://connect.composio.dev/link/w'])
  assert.deepEqual(result, { state: 's7', teamId: 'team1', connection })
})

test('closing the app window cancels the flow and forgets it', async () => {
  startReply = { state: 's8', authorizeUrl: 'https://connect.composio.dev/link/v' }
  const before = calls.length
  const result = await inWindow(async () => null)

  assert.deepEqual(result, { state: 's8', teamId: 'team1', error: 'access_denied' })
  assert.equal(calls.length, before + 1)
  assert.deepEqual(
    await flow.completeCatalogConnectionUrl('mexerica://composio-connection?state=s8&code=late'),
    { state: null, error: 'composio_connection_not_found' },
  )
})

test('each window finishes only its own flow: the return of another flow closes nothing', async () => {
  startReply = { state: 's9', authorizeUrl: 'https://connect.composio.dev/link/s9' }
  completeReply = () => connection
  const first = inWindow(async (_url, isReturn) => {
    assert.equal(isReturn('mexerica://composio-connection?state=s10&code=c'), false)
    assert.equal(isReturn('mexerica://composio-connection?state=s9&code=c-9'), true)

    return { returned: 'mexerica://composio-connection?state=s10&code=c' }
  })

  assert.deepEqual(await first, { state: 's9', teamId: 'team1', error: 'access_denied' })
  assert.deepEqual(
    await flow.completeCatalogConnectionUrl('mexerica://composio-connection?state=s9&code=c-9'),
    { state: null, error: 'composio_connection_not_found' },
  )
})

test('a window that fails to open ends its flow', async () => {
  startReply = { state: 's11', authorizeUrl: 'https://connect.composio.dev/link/s11' }
  await assert.rejects(
    inWindow(async () => {
      throw new Error('no window')
    }),
  )
  assert.deepEqual(
    await flow.completeCatalogConnectionUrl('mexerica://composio-connection?state=s11&code=x'),
    { state: null, error: 'composio_connection_not_found' },
  )
})

test('while its window is open, the same return from the browser finishes nothing', async () => {
  startReply = { state: 's12', authorizeUrl: 'https://connect.composio.dev/link/s12' }
  completeReply = () => connection
  const before = calls.length
  const result = await inWindow(async () => {
    assert.equal(
      await flow.completeCatalogConnectionUrl('mexerica://composio-connection?state=s12&code=b'),
      null,
    )

    return { returned: 'mexerica://composio-connection?state=s12&code=c-12' }
  })

  assert.deepEqual(result, { state: 's12', teamId: 'team1', connection })
  // Only the start and the window's own return reached the server, never the browser's code.
  assert.deepEqual(
    calls.slice(before).map((call) => [call.route.split('/').at(-1), call.body]),
    [
      ['start', { toolkit: 'notes_app' }],
      ['complete', { state: 's12', code: 'c-12' }],
    ],
  )
})

test('"Open in browser" hands the first link to the browser and waits for that flow alone', async () => {
  completeReply = () => connection
  browser.length = 0
  startReply = { state: 's13', authorizeUrl: 'https://connect.composio.dev/link/s13' }
  const first = inWindow(async () => ({ browser: true }))

  await new Promise((resolve) => setTimeout(resolve, 0))
  startReply = { state: 's14', authorizeUrl: 'https://connect.composio.dev/link/s14' }
  const second = inWindow(async () => ({ browser: true }))

  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.deepEqual(browser, [
    'https://connect.composio.dev/link/s13',
    'https://connect.composio.dev/link/s14',
  ])
  // Two flows wait in the browser at once; each return reaches only its own.
  const settled: string[] = []

  void first.then(() => settled.push('s13'))
  void second.then(() => settled.push('s14'))
  await flow.completeCatalogConnectionUrl('mexerica://composio-connection?state=s14&code=c-14')
  assert.deepEqual(await second, { state: 's14', teamId: 'team1', connection })
  assert.deepEqual(settled, ['s14'])
  await flow.completeCatalogConnectionUrl(
    'mexerica://composio-connection?state=s13&error=access_denied',
  )
  assert.deepEqual(await first, { state: 's13', teamId: 'team1', error: 'access_denied' })
})

test('a key connection starts only on a server that announced key services', async () => {
  startReply = { state: 'key-1', authorizeUrl: 'https://connect.composio.dev/link/key' }
  try {
    capabilitiesReply = { composioCatalog: true, composioConnections: true }
    await assert.rejects(flow.startCatalogConnection('team1', 'tavily', undefined, 'key'))
    assert.notEqual(calls.at(-1)?.method, 'POST')
    capabilitiesReply = {
      composioCatalog: true,
      composioConnections: true,
      composioGenericKeys: true,
    }
    await flow.startCatalogConnection('team1', 'tavily', undefined, 'key')
    assert.deepEqual(calls.at(-1), {
      method: 'POST',
      route: '/teams/team1/composio-connections/start-personal-key',
      body: { toolkit: 'tavily' },
    })
    await flow.startCatalogConnection('team1', 'tavily', 'old-connection', 'key')
    assert.deepEqual(calls.at(-1)?.body, { toolkit: 'tavily', reconnect: 'old-connection' })
    await flow.startCatalogConnection('team1', 'notes_app')
    assert.equal(calls.at(-1)?.route, '/teams/team1/composio-connections/start')
  } finally {
    flow.forgetCatalogConnection('key-1')
    capabilitiesReply = undefined
  }
})

test('with no server answer the key connection never reaches a start route', async () => {
  const before = calls.length

  await assert.rejects(flow.startCatalogConnection('team1', 'tavily', undefined, 'key'))
  assert.equal(
    calls.slice(before).some(({ method }) => method === 'POST'),
    false,
  )
})

test('a setup request carries only the service and refuses a malformed one', async () => {
  await flow.requestCatalogSetup('team1', 'zoho')
  assert.deepEqual(calls.at(-1), {
    method: 'POST',
    route: '/teams/team1/composio-connections/setup-requests',
    body: { toolkit: 'zoho' },
  })
  const count = calls.length

  await assert.rejects(flow.requestCatalogSetup('team1', '../x'))
  assert.equal(calls.length, count)
})

test('the list of services names the team, so "requested" is read per team', async () => {
  await flow.listCatalogServices({ q: ' zo ', team: 'team1' })
  assert.equal(calls.at(-1)?.route, '/composio-catalog/services?q=zo&team=team1')
  await flow.listCatalogServices({})
  assert.equal(calls.at(-1)?.route, '/composio-catalog/services')
})

test('the Bots confirmed for a new account go with its start, never with a reconnect or the team', async () => {
  session = new AbortController()
  const bots = {
    mode: 'all' as const,
    botIds: ['bot-1'],
    listVersion: 'v1',
    confirmAllActions: true as const,
  }
  const start = (...args: Parameters<typeof flow.startCatalogConnection>) =>
    flow.startCatalogConnection(...args)

  capabilitiesReply = {
    composioCatalog: true,
    composioConnections: true,
    composioGenericKeys: true,
    composioTeamConnections: 1,
  }
  startReply = { state: 'fixture-bots', authorizeUrl: 'https://connect.composio.dev/link/fixture' }
  try {
    await start('team1', 'notes_app', undefined, undefined, undefined, undefined, bots)
    assert.deepEqual(calls.at(-1)?.body, { toolkit: 'notes_app', bots })
    await start('team1', 'notes_app', undefined, 'key', undefined, undefined, bots)
    assert.deepEqual(calls.at(-1)?.body, { toolkit: 'notes_app', bots })
    await start('team1', 'notes_app', 'c1', undefined, undefined, undefined, bots)
    assert.deepEqual(calls.at(-1)?.body, { toolkit: 'notes_app', reconnect: 'c1' })
    await start('team1', 'notes_app')
    assert.deepEqual(calls.at(-1)?.body, { toolkit: 'notes_app' })
  } finally {
    flow.forgetCatalogConnection('fixture-bots')
    capabilitiesReply = undefined
  }
})
