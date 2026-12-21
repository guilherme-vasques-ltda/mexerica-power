import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { createServer } from 'node:http'
import { text } from 'node:stream/consumers'
import { mock, test } from 'node:test'

import { appDialogHtml } from '../app-dialog-html.ts'
import { authSession } from '../auth-session.ts'

import type { AppDialogOptions } from '../app-dialog-html.ts'
import type { NativeTest } from './model-check.ts'
import type { IpcMainInvokeEvent } from 'electron'
import type { TestContext } from 'node:test'

class Sender extends EventEmitter {
  mainFrame = { url: 'app://./index.html#/settings' }
  attached = true
  destroyed = false
  response = 0
  prompts: AppDialogOptions[] = []

  isDestroyed() {
    return this.destroyed
  }

  close() {
    this.destroyed = true
    this.emit('destroyed')
  }
}

mock.module('electron', {
  namedExports: {
    BrowserWindow: { fromWebContents: (sender: Sender) => (sender.attached ? sender : null) },
  },
})
mock.module('../app-dialog.ts', {
  namedExports: {
    showAppDialog(parent: Sender, options: AppDialogOptions) {
      parent.prompts.push(options)

      return Promise.resolve(parent.response === 1)
    },
  },
})

const { modelCheck } = await import('./model-check.ts')
const cancelled = { status: 'cancelled' }

function toolReply(raw: string) {
  const request = JSON.parse(raw) as { messages: { content: string }[] }
  const code = /"([a-f0-9]{16})"/u.exec(request.messages[0].content)?.[1]
  const fn = { name: 'confirm_sample', arguments: JSON.stringify({ code }) }
  const tool_calls = [{ id: 'one', type: 'function', function: fn }]

  return { choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', tool_calls } }] }
}

async function setup(t: TestContext) {
  const sender = new Sender()
  const apiKey = randomBytes(24).toString('hex')
  const model = 'vendor/model-a'
  const requests: string[] = []
  const server = createServer((request, response) => {
    const keyed = request.headers.authorization === `Bearer ${apiKey}`

    requests.push(`${request.method} ${request.url} ${keyed ? 'keyed' : 'anonymous'}`)
    if (!keyed) {
      response.writeHead(401).end()

      return
    }
    response.setHeader('content-type', 'application/json')
    if (request.method === 'GET') {
      sender.emit('request')
      response.end(JSON.stringify({ data: [{ id: model }] }))

      return
    }
    void text(request).then((body) => {
      sender.emit('request')
      response.end(JSON.stringify(toolReply(body)))
    })
  })

  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve))
  authSession.set('test-session', 'owner')
  t.after(() => {
    authSession.set(null, null)
    server.close()
    server.closeAllConnections()
    assert.equal(sender.listenerCount('destroyed'), 0)
  })
  const address = server.address()

  assert.ok(address && typeof address !== 'string')
  const baseUrl = `http://localhost:${String(address.port)}/v1`
  const input = { action: 'tools', protocol: 'openai-chat', apiKey, baseUrl, model }
  const run = (
    value: unknown = input,
    senderFrame: unknown = sender.mainFrame,
    native?: NativeTest,
  ) => modelCheck({ sender, senderFrame } as unknown as IpcMainInvokeEvent, value, native)

  return { run, sender, input, requests }
}

test('listing models and checking the key never generate a completion', async (t) => {
  const { run, input, requests, sender } = await setup(t)

  assert.deepEqual(await run({ ...input, action: 'list' }), { status: 'ok', models: [input.model] })
  assert.deepEqual(requests, ['GET /v1/models keyed'])
  assert.deepEqual(await run({ ...input, action: 'key' }), { status: 'ok' })
  assert.deepEqual(requests, [
    'GET /v1/models keyed',
    'GET /v1/models keyed',
    'GET /v1/models anonymous',
  ])
  assert.equal(sender.prompts.length, 0)
})

test('only the window can confirm one generation, with cancel as the default on every attempt', async (t) => {
  const { run, sender, input, requests } = await setup(t)
  const forged = { ...input, confirmed: true, response: 1 }

  assert.deepEqual(await run(forged), cancelled)
  assert.deepEqual(requests, [])
  sender.response = 1
  assert.deepEqual(await run(), { status: 'ok' })
  sender.response = 0
  assert.deepEqual(await run(forged), cancelled)
  assert.deepEqual(requests, ['POST /v1/chat/completions keyed'])
  assert.equal(sender.prompts.length, 3)
  for (const prompt of sender.prompts) {
    const detail = prompt.detail ?? ''

    assert.ok(!JSON.stringify(prompt).includes(input.apiKey))
    assert.ok(detail.includes(new URL(input.baseUrl).host))
    assert.ok(detail.includes(input.model))
    assert.match(detail, /may charge/u)
    assert.match(appDialogHtml(prompt), /<button autofocus>Cancel<\/button>/u)
    assert.match(
      appDialogHtml({ ...prompt, cancelLabel: '<Back>' }),
      /<button autofocus>&lt;Back&gt;<\/button>/u,
    )
    assert.equal(prompt.confirmLabel, 'Run test')
  }
})

test('a concurrent request cannot share the same confirmation', async (t) => {
  const { run, sender, requests } = await setup(t)

  sender.response = 1
  const first = run()
  const duplicate = run()

  assert.deepEqual(await duplicate, cancelled)
  assert.deepEqual(await first, { status: 'ok' })
  assert.equal(sender.prompts.length, 1)
  assert.deepEqual(requests, ['POST /v1/chat/completions keyed'])
})

test('a conversation test uses a fresh main-process confirmation, never the supplied key or URL', async (t) => {
  const { run, sender, requests, input } = await setup(t)
  const native = {
    action: 'native-tools',
    instanceId: 'engine-test',
    teamId: 'team',
    chatId: 'chat',
    model: input.model,
  }
  let approved = 0
  const testNative: NativeTest = async (request) => {
    const { confirm, check, signal, ...scope } = request

    assert.deepEqual(scope, {
      instanceId: native.instanceId,
      teamId: native.teamId,
      chatId: native.chatId,
      model: native.model,
    })
    assert.equal(signal.aborted, false)
    if (!(await confirm(scope.model, 'example.invalid'))) return 'cancelled'
    check()
    approved++

    return 'ok'
  }
  const forged = { ...input, ...native, confirmed: true }

  assert.deepEqual(await run(forged, sender.mainFrame, testNative), cancelled)
  sender.response = 1
  assert.deepEqual(await run(forged, sender.mainFrame, testNative), { status: 'ok' })
  assert.equal(approved, 1)
  assert.equal(requests.length, 0)
  assert.equal(sender.prompts.length, 2)
  assert.ok(sender.prompts.every((prompt) => !JSON.stringify(prompt).includes(input.apiKey)))
})

test('only the signed-in main frame of the app can start a check', async (t) => {
  const { run, input, sender, requests } = await setup(t)

  sender.response = 1
  assert.deepEqual(await run(input, null), cancelled)
  assert.deepEqual(await run(input, { ...sender.mainFrame }), cancelled)
  sender.mainFrame.url = 'https://example.invalid/index.html'
  assert.deepEqual(await run(), cancelled)
  sender.mainFrame.url = 'app://./index.html'
  sender.attached = false
  assert.deepEqual(await run(), cancelled)
  sender.attached = true
  authSession.set(null, null)
  assert.deepEqual(await run(), cancelled)
  assert.equal(sender.prompts.length, 0)
  assert.deepEqual(requests, [])
})

test('invalid input and key material in the destination or model never reach a dialog or a provider', async (t) => {
  const { run, input, sender, requests } = await setup(t)

  sender.response = 1
  for (const value of [
    null,
    { ...input, action: 'unknown' },
    { ...input, protocol: 'other' },
    { ...input, model: 'not a model' },
    { ...input, model: input.apiKey },
    { ...input, model: Buffer.from(input.apiKey).toString('base64url') },
    { ...input, baseUrl: `${input.baseUrl}/${input.apiKey}` },
    { ...input, baseUrl: `${input.baseUrl}?extra=true` },
    { ...input, apiKey: '' },
  ])
    assert.deepEqual(await run(value), { status: 'api' })
  assert.equal(sender.prompts.length, 0)
  assert.deepEqual(requests, [])
})

const changes = {
  'switching accounts': () => authSession.set('other-session', 'other'),
  'closing the window': (sender: Sender) => sender.close(),
  'replacing the frame': (sender: Sender) => {
    sender.mainFrame = { ...sender.mainFrame }
  },
}

for (const [label, change] of Object.entries(changes)) {
  test(`${label} during confirmation prevents the request`, async (t) => {
    const { run, sender, requests } = await setup(t)

    sender.response = 1
    const pending = run()

    assert.equal(sender.prompts.length, 1)
    change(sender)
    assert.deepEqual(await pending, cancelled)
    assert.deepEqual(requests, [])
  })

  for (const action of ['list', 'key', 'tools']) {
    test(`${label} drops the in-flight ${action} result`, async (t) => {
      const { run, sender, requests, input } = await setup(t)

      sender.response = 1
      sender.once('request', () => change(sender))
      assert.deepEqual(await run({ ...input, action }), cancelled)
      assert.equal(requests.filter((call) => call.endsWith(' keyed')).length, 1)
      if (requests.length > 1) {
        assert.equal(action, 'key')
        assert.deepEqual(requests.slice(1), ['GET /v1/models anonymous'])
      }
    })
  }
}

test('a sign-in credential cannot start a tool check on a gateway', async (t) => {
  const { run, sender } = await setup(t)
  const fetches = t.mock.method(globalThis, 'fetch', () => Promise.reject(new Error('offline')))
  const result = await run({
    action: 'tools',
    protocol: 'openai-chat',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKey: ['sk', 'ant', 'oat01', 'example'].join('-'),
    model: 'example',
  })

  assert.deepEqual(result, { status: 'key' })
  assert.equal(fetches.mock.callCount(), 0)
  assert.equal(sender.prompts.length, 0)
})

test('a key from another company never leaves for a provider card', async (t) => {
  const { run, sender } = await setup(t)
  const fetches = t.mock.method(globalThis, 'fetch', () => Promise.reject(new Error('offline')))
  const apiKey = 'sk-ant-SYNTHETIC-MARKER-123'

  for (const action of ['list', 'key', 'tools']) {
    const result = await run({
      action,
      protocol: 'openai-chat',
      baseUrl: 'https://api.openai.com/v1',
      apiKey,
      model: 'gpt-fixture',
    })

    assert.deepEqual(result, { status: 'key' })
    assert.doesNotMatch(JSON.stringify(result), /SYNTHETIC-MARKER/u)
  }
  assert.equal(fetches.mock.callCount(), 0)
  assert.equal(sender.prompts.length, 0)
})

test('a gateway card still receives a key from another company', async (t) => {
  const { run } = await setup(t)
  const fetches = t.mock.method(globalThis, 'fetch', () => Promise.reject(new Error('offline')))

  await run({
    action: 'key',
    protocol: 'openai-chat',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKey: 'sk-ant-SYNTHETIC-MARKER-123',
  })
  assert.ok(fetches.mock.callCount() > 0)
})

test('a tool test that cannot prove anything is refused before any prompt or request', async (t) => {
  const { run, input, sender, requests } = await setup(t)
  const fetched: string[] = []

  t.mock.method(globalThis, 'fetch', async (url: string) => {
    fetched.push(url)

    return new Response(null, { status: 500 })
  })
  sender.response = 1
  const official = { ...input, baseUrl: 'https://api.openai.com/v1' }

  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-20T12:00:00Z') })
  assert.deepEqual(await run({ ...official, model: 'gpt-5-mini' }), { status: 'retired' })
  assert.deepEqual(await run({ ...official, model: 'gpt-6.2-sol' }), { status: 'route' })
  assert.deepEqual(await run({ ...official, model: 'gpt-6.3-astra' }), { status: 'route' })
  assert.equal(sender.prompts.length, 0)
  assert.deepEqual(fetched, [])
  assert.deepEqual(requests, [])
})

test('a real OpenAI key without permission for the model stays accepted when the tool test is refused', async (t) => {
  const { run, input, sender } = await setup(t)
  const official = { ...input, baseUrl: 'https://api.openai.com/v1', model: 'gpt-6-nova' }
  const original = globalThis.fetch
  const calls: string[] = []
  let listing = (_keyed: boolean) =>
    Response.json({ error: { message: 'Missing scopes: api.model.read' } }, { status: 403 })

  t.mock.method(globalThis, 'fetch', (url: string, init?: RequestInit) => {
    if (new URL(url).protocol === 'http:') return original(url, init)
    const keyed = new Headers(init?.headers).get('authorization') === `Bearer ${input.apiKey}`

    calls.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`)
    if (init?.method === 'POST')
      return Promise.resolve(
        Response.json({ error: { message: 'Missing scopes: model.request' } }, { status: 403 }),
      )

    return Promise.resolve(listing(keyed))
  })
  sender.response = 1
  assert.deepEqual(await run(official), { status: 'restricted' })
  assert.deepEqual(calls, ['POST /v1/chat/completions', 'GET /v1/models'])
  listing = (keyed) =>
    keyed ? Response.json({ data: [{ id: 'gpt-6-nova' }] }) : new Response(null, { status: 401 })
  assert.deepEqual(await run(official), { status: 'restricted' })
  listing = () => new Response(null, { status: 403 })
  assert.deepEqual(await run(official), { status: 'key' })
  listing = () => Response.json({ error: { code: 'invalid_api_key' } }, { status: 401 })
  assert.deepEqual(await run(official), { status: 'key' })
  assert.equal(calls.filter((call) => call.startsWith('POST')).length, 4)
})

test('a refused tool test elsewhere stays a refused key with no extra request', async (t) => {
  const { run, input, sender, requests } = await setup(t)
  const original = globalThis.fetch

  t.mock.method(globalThis, 'fetch', (url: string, init?: RequestInit) =>
    init?.method === 'POST' && !url.includes('127.0.0.1')
      ? Promise.resolve(new Response(null, { status: 403 }))
      : original(url, init),
  )
  sender.response = 1
  assert.deepEqual(await run(input), { status: 'key' })
  assert.deepEqual(requests, [])
})
