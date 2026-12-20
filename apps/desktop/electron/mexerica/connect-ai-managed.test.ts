import '../main/mexerica/engine/test-enabled.ts'

import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mock, test } from 'node:test'

import { keyConflictAt } from '../../src/mexerica/connect-ai/checks.ts'
import { authSession } from '../auth-session.ts'

import type { IpcMainInvokeEvent } from 'electron'

const sender = { mainFrame: { url: 'app://./index.html' }, getType: () => 'window' }
const event = { sender, senderFrame: sender.mainFrame } as unknown as IpcMainInvokeEvent

mock.module('electron', {
  namedExports: {
    app: {},
    BrowserWindow: { fromWebContents: (value: unknown) => value === sender },
  },
})
mock.module('../main/local-runtime/index.ts', {
  namedExports: {
    engineCatalog: undefined,
    reconnectLocalRuntime: assert.fail,
    testNativeTool: assert.fail,
  },
})
mock.module('../main/mexerica/engine/announcement.ts', {
  namedExports: { refreshBorrowed: assert.fail },
})
mock.module('./model-check.ts', { namedExports: { modelCheck: assert.fail, keyConflictAt } })

const { connectAiChannels } = await import('./connect-ai.ts')
const { acceptEngineOffer } = await import('../main/mexerica/engine/activation.ts')

test('the managed offer returns all supported models in order only to the current account', async () => {
  let status = 200
  let version = 1
  let requests = 0
  let switchAccount = false
  const server = createServer((request, response) => {
    requests++
    response.writeHead(status, { 'Content-Type': 'application/json' })
    if (request.method !== 'GET' || request.url !== '/mexerica-ai/capabilities') {
      response.end('{}')

      return
    }
    if (switchAccount) authSession.set('another-fixture', 'another-owner')
    response.end(
      JSON.stringify({
        mexericaAi: {
          version,
          models: ['default-model', 'second-model', 'second-model', 'third-model', 'bad model'],
        },
      }),
    )
  })

  await new Promise<void>((ready) => server.listen(0, 'localhost', ready))
  const address = server.address()

  assert.ok(address && typeof address !== 'string')
  const origin = `http://localhost:${address.port}`
  const read = connectAiChannels['agent:mexericaAiModels']
  const models = (userId: string) => read(event, userId)

  try {
    authSession.use(origin, null, null)
    assert.deepEqual(await models('owner'), [])
    authSession.use(origin, 'fixture', 'owner')
    assert.deepEqual(await models('owner'), [])
    acceptEngineOffer(authSession.context().signal, {
      mexericaEngine: 1,
      mexericaEnginePlatforms: [process.platform],
    })
    assert.deepEqual(await models('another-owner'), [])
    assert.deepEqual(await read({ ...event, senderFrame: null }, 'owner'), [])
    assert.equal(requests, 0)
    assert.deepEqual(await models('owner'), ['default-model', 'second-model', 'third-model'])
    version = 2
    assert.deepEqual(await models('owner'), [])
    status = 404
    assert.deepEqual(await models('owner'), [])
    status = 503
    assert.deepEqual(await models('owner'), [])
    status = 200
    version = 1
    switchAccount = true
    await assert.rejects(models('owner'), { name: 'AccountChangedError' })
    assert.equal(requests, 5)
  } finally {
    authSession.use(origin, null, null)
    await new Promise<void>((closed) => server.close(() => closed()))
  }
})

test('proving a key from another company refuses it before any request', async (t) => {
  const fetches = t.mock.method(globalThis, 'fetch', () => Promise.reject(new Error('offline')))
  const prove = connectAiChannels['agent:mexericaConnectAiProveKey']
  const result = await prove(
    undefined,
    'https://generativelanguage.googleapis.com/v1beta/openai',
    'openai-chat',
    ' sk-ant-SYNTHETIC-MARKER-123\n',
  )

  assert.deepEqual(result, { failure: { reason: 'key', request: '' } })
  assert.doesNotMatch(JSON.stringify(result), /SYNTHETIC-MARKER/u)
  assert.equal(fetches.mock.callCount(), 0)
})
