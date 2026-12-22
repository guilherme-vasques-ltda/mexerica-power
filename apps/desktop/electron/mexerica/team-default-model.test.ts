import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { authSession } from '../auth-session.ts'

mock.module('../api-endpoint.ts', { namedExports: { apiUrl: () => '' } })
mock.module('../auth/config.ts', {
  namedExports: { readConfig: () => assert.fail('unexpected account lookup') },
})
const { readDefaultModelCatalog, readTeamDefaultModel, saveTeamDefaultModel } =
  await import('./team-default-model.ts')

const teamId = 'a'.repeat(24)
const userId = 'user-a'
const choice = { runtimeId: 'runtime', model: 'model' }
const open = () => {
  authSession.set(crypto.randomUUID(), userId)

  return { teamId, userId, epoch: authSession.context().epoch }
}

test('the picker reads capabilities, setting and membership under one account', async (t) => {
  const scope = open()
  const paths: string[] = []

  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname

    paths.push(path)
    assert.equal(init.cache, 'no-store')
    assert.equal(init.redirect, 'error')
    if (path.endsWith('/capabilities')) return Response.json({ teamDefaultModel: 2 })
    if (path.endsWith(`/members/${userId}`))
      return Response.json({ member: { id: userId, role: 'ADMINISTRATOR' } })

    assert.equal(new URL(url).searchParams.get('version'), '2')

    return Response.json({ version: 2, defaultModel: choice })
  })
  assert.deepEqual(await readTeamDefaultModel(scope), {
    state: 'ready',
    value: choice,
    admin: true,
  })
  assert.deepEqual(paths, [
    '/agent/bots/capabilities',
    `/teams/${teamId}/default-model`,
    `/teams/${teamId}/members/${userId}`,
  ])
})

test('a replaced session cannot finish or start a read, catalog lookup or save even after returning', async (t) => {
  const scope = open()
  const fetches = t.mock.method(globalThis, 'fetch', async () => {
    authSession.set(crypto.randomUUID(), 'user-b')
    open()

    return Response.json({ teamDefaultModel: 2 })
  })

  assert.deepEqual(await readTeamDefaultModel(scope), { state: 'ended' })
  assert.deepEqual(await readTeamDefaultModel(scope), { state: 'ended' })
  assert.deepEqual(await saveTeamDefaultModel(scope, choice), { state: 'ended' })
  assert.deepEqual(await readDefaultModelCatalog(scope, 'runtime'), { state: 'ended' })
  assert.equal(fetches.mock.callCount(), 1)
})

test('a rejected setting or membership cannot return the model from an earlier step', async (t) => {
  const scope = open()
  let refused = '/default-model'

  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const path = new URL(url).pathname

    if (path.endsWith('/capabilities')) return Response.json({ teamDefaultModel: 2 })
    if (path.endsWith(refused) || new URL(url).searchParams.has('catalog'))
      return new Response(null, { status: 403 })
    if (path.endsWith('/default-model')) return Response.json({ version: 2, defaultModel: choice })

    return Response.json({ member: { id: userId, role: 'EDITOR' } })
  })
  assert.deepEqual(await readTeamDefaultModel(scope), { state: 'denied' })
  refused = `/members/${userId}`
  assert.deepEqual(await readTeamDefaultModel(scope), { state: 'denied' })
  refused = '/catalog'
  assert.deepEqual(await readTeamDefaultModel(scope), {
    state: 'ready',
    value: choice,
    admin: false,
  })
  assert.deepEqual(await readDefaultModelCatalog(scope, 'runtime'), { state: 'denied' })
})

test('in-flight saves and catalogs end with their session and are not replayed', async (t) => {
  const scope = open()
  let release!: (response: Response) => void
  const reply = new Promise<Response>((resolve) => {
    release = resolve
  })
  const requests: RequestInit[] = []

  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    requests.push(init)

    return reply
  })
  const save = saveTeamDefaultModel(scope, choice)
  const catalog = readDefaultModelCatalog(scope, 'runtime')

  assert.equal(requests.length, 2)
  assert.equal(requests[0]?.method, 'PUT')
  assert.deepEqual(JSON.parse(String(requests[0]?.body)), { version: 2, defaultModel: choice })
  authSession.set(crypto.randomUUID(), 'user-b')
  open()
  assert.ok(requests.every((request) => request.signal?.aborted))
  release(Response.json({ defaultModel: choice }))
  assert.deepEqual(await save, { state: 'ended' })
  assert.deepEqual(await catalog, { state: 'ended' })
  assert.equal(requests.length, 2)
})

test('an unrelated account or malformed team never starts a request', async (t) => {
  const scope = open()
  const transport = t.mock.method(globalThis, 'fetch', async () => Response.json({}))

  assert.deepEqual(await readTeamDefaultModel({ ...scope, userId: 'user-b' }), { state: 'ended' })
  assert.deepEqual(await saveTeamDefaultModel({ ...scope, teamId: '' }, null), { state: 'ended' })
  assert.equal(transport.mock.callCount(), 0)
})

test('a dormant catalog lists its exact models but an offline connection offers none', async (t) => {
  const scope = open()
  const models = [{ value: 'first', name: 'First' }]
  let status = 'dormant'

  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(new URL(url).pathname, `/teams/${teamId}/default-model`)
    assert.equal(new URL(url).searchParams.get('catalog'), 'runtime')
    assert.equal(new URL(url).searchParams.get('version'), '2')

    return Response.json({ version: 2, status, options: [{ kind: 'model', options: models }] })
  })
  assert.deepEqual(await readDefaultModelCatalog(scope, 'runtime'), {
    state: 'ready',
    available: true,
    models,
  })
  status = 'offline'
  assert.deepEqual(await readDefaultModelCatalog(scope, 'runtime'), {
    state: 'ready',
    available: false,
    models: [],
  })
})

test('a previous server never supplies a selection or a catalog to the current picker', async (t) => {
  const scope = open()
  let version = 1
  const requests = t.mock.method(globalThis, 'fetch', async (url: string) =>
    new URL(url).pathname.endsWith('/capabilities')
      ? Response.json({ teamDefaultModel: version })
      : Response.json({ defaultModel: choice }),
  )

  assert.deepEqual(await readTeamDefaultModel(scope), { state: 'unsupported' })
  assert.equal(requests.mock.callCount(), 1)
  version = 2
  assert.deepEqual(await readTeamDefaultModel(scope), { state: 'failed' })
  assert.deepEqual(await readDefaultModelCatalog(scope, 'runtime'), { state: 'failed' })
})

test('HTTP refusal, transport failure and a server without the feature are distinct', async (t) => {
  const scope = open()
  let status = 401

  t.mock.method(globalThis, 'fetch', async () => {
    if (!status) throw new TypeError('offline')

    return Response.json({}, { status })
  })
  for (status of [401, 403]) {
    assert.deepEqual(await readTeamDefaultModel(scope), { state: 'denied' })
    assert.deepEqual(await saveTeamDefaultModel(scope, null), { state: 'denied' })
  }
  status = 0
  assert.deepEqual(await readTeamDefaultModel(scope), { state: 'failed' })
  status = 200
  assert.deepEqual(await readTeamDefaultModel(scope), { state: 'unsupported' })
})
