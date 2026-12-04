import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const calls: { method: string; route: string; body?: unknown }[] = []
const opened: string[] = []
let completeReply: () => unknown = () => ({})
let startReply: unknown = {}

mock.module('../atlas/client.ts', {
  namedExports: {
    call: async (method: string, route: string, body?: unknown) => {
      calls.push({ method, route, body })
      if (route.endsWith('/start')) return startReply
      if (route.endsWith('/complete')) return completeReply()
      throw new Error(
        `__ATLAS_API_ERROR__${JSON.stringify({ code: 'route_not_found', message: 'x' })}`,
      )
    },
  },
})

const flow = await import('./composio-connections.ts')

const connection = {
  id: 'c1',
  toolkit: 'notes_app',
  serviceName: 'Notes',
  status: 'active',
  displayName: 'Notes 1',
  name: null,
  number: 1,
}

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

  assert.deepEqual(result, { state: 's1', connection })
  assert.deepEqual(calls.at(-1), {
    method: 'POST',
    route: '/teams/team1/composio-connections/complete',
    body: { state: 's1', code: 'c-1' },
  })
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
    { state: 's2', error: 'composio_identity_mismatch' },
  )
  completeReply = () => connection
  assert.deepEqual(await flow.completeCatalogConnectionAsNew('s2'), { state: 's2', connection })
  assert.deepEqual(calls.at(-1)?.body, { state: 's2', code: 'c-2', asNew: true })
})

test('a cancelled return forgets the flow', async () => {
  startReply = { state: 's3', authorizeUrl: 'https://connect.composio.dev/link/z' }
  await flow.startCatalogConnection('team1', 'notes_app')

  assert.deepEqual(
    await flow.completeCatalogConnectionUrl(
      'mexerica://composio-connection?state=s3&error=access_denied',
    ),
    { state: 's3', error: 'access_denied' },
  )
  assert.deepEqual(await flow.completeCatalogConnectionAsNew('s3'), {
    state: 's3',
    error: 'composio_connection_not_found',
  })
})
