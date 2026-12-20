import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createServer } from 'node:http'
import { mock, test } from 'node:test'

import {
  CONNECT_AI_PROVIDERS,
  keyProofUrl,
  providerModelList,
} from '../../../../src/mexerica/connect-ai/catalog.ts'
import { authSession } from '../../../auth-session.ts'

import { providerChecks, verifiedCard } from './provider-checks.ts'

import type { CompatibleProtocol } from '../../../../src/mexerica/compatible-provider-types.ts'
import type { AppDialogOptions } from '../../../app-dialog-html.ts'
import type { IpcMainInvokeEvent } from 'electron'
import type { RequestListener } from 'node:http'
import type { TestContext } from 'node:test'

const apiKey = 'synthetic-provider-check'
const protocol = 'openai-chat'

async function local(t: TestContext, listener: RequestListener) {
  const server = createServer(listener)

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const address = server.address()

  assert(address && typeof address !== 'string')

  return `http://127.0.0.1:${address.port}/v1/`
}

for (const shape of ['openai-chat', 'anthropic-messages'] as const) {
  test(`${shape} lists only returned IDs and checks the key independently`, async (t) => {
    const calls: boolean[] = []
    let anonymous = 403
    const baseUrl = await local(t, (request, response) => {
      assert.equal(request.method, 'GET')
      assert.equal(request.url, '/v1/models')
      const { authorization, 'x-api-key': key, 'anthropic-version': version } = request.headers
      const keyed = authorization !== undefined || key !== undefined

      calls.push(keyed)
      if (shape === 'anthropic-messages') {
        assert.equal(version, '2023-06-01')
        assert.equal(authorization, undefined)
        if (keyed) assert.equal(key, apiKey)
      } else {
        assert.equal(key, undefined)
        if (keyed) assert.equal(authorization, `Bearer ${apiKey}`)
      }
      const data = [
        { id: 'vendor/a' },
        { id: 'vendor/a' },
        { id: 'vendor/b:trial' },
        { id: apiKey },
        { id: Buffer.from(apiKey).toString('base64url') },
        { id: 'not an id' },
        { id: 21 },
      ]

      response.writeHead(keyed ? 200 : anonymous).end(JSON.stringify({ data }))
    })
    const input = { baseUrl, protocol: shape, apiKey }

    assert.deepEqual(await providerChecks('list', input, t.signal), {
      status: 'ok',
      models: ['vendor/a', 'vendor/b:trial'],
    })
    assert.deepEqual(calls, [true])
    assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'ok' })
    assert.deepEqual(calls, [true, true, false])
    anonymous = 200
    assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'unverified' })
    anonymous = 503
    assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'api' })
    assert.deepEqual(calls, [true, true, false, true, false, true, false])
  })
}

test('refusals and redirects never forward the key or echo an error body', async (t) => {
  let calls = 0
  let status = 401
  const baseUrl = await local(t, (request, response) => {
    calls++
    assert.equal(request.url, '/v1/models')
    response.writeHead(status, { location: '/elsewhere' }).end(apiKey)
  })
  const input = { baseUrl, protocol, apiKey } as const

  for (const action of ['list', 'key'] as const) {
    for (status of [401, 403])
      assert.deepEqual(await providerChecks(action, input, t.signal), { status: 'key' })
    status = 307
    assert.deepEqual(await providerChecks(action, input, t.signal), { status: 'api' })
  }
  assert.equal(calls, 6)
})

test('empty catalogs stay empty and malformed or oversized responses fail', async (t) => {
  let body = JSON.stringify({ data: [] })
  const baseUrl = await local(t, (_, response) => response.end(body))
  const input = { baseUrl, protocol, apiKey } as const
  const list = () => providerChecks('list', input, t.signal)

  assert.deepEqual(await list(), { status: 'ok', models: [] })
  body = JSON.stringify({ data: Array.from({ length: 1001 }, (_, id) => ({ id: String(id) })) })
  assert.equal((await list()).models?.length, 1000)
  body = JSON.stringify({ data: [], padding: 'x'.repeat(1024 * 1024) })
  assert.deepEqual(await list(), { status: 'api' })
  body = JSON.stringify({ error: apiKey })
  assert.deepEqual(await list(), { status: 'api' })
  body = '<html>'
  assert.deepEqual(await list(), { status: 'api' })
})

test('cancellation and invalid settings make no requests', async (t) => {
  let calls = 0
  const baseUrl = await local(t, (_, response) => {
    calls++
    response.end()
  })
  const input = { baseUrl, protocol, apiKey } as const

  assert.deepEqual(await providerChecks('key', input, AbortSignal.abort()), {
    status: 'unreached',
  })
  const bad = { ...input, baseUrl: `${baseUrl}?query` }

  assert.deepEqual(await providerChecks('list', bad, t.signal), { status: 'api' })
  assert.deepEqual(await providerChecks('key', { ...input, apiKey: '' }, t.signal), {
    status: 'key',
  })
  assert.equal(calls, 0)
})

test('OpenRouter proves a key only on its dedicated route, independently of listing', async (t) => {
  const baseUrl = 'https://openrouter.ai/api/v1/'
  const input = { baseUrl, protocol, apiKey } as const
  const calls: string[] = []
  let status = 401

  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(url)
    assert.equal(init.method ?? 'GET', 'GET')
    assert.equal(init.redirect, 'manual')
    assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`)
    if (url.endsWith('/models')) return Response.json({ data: [{ id: 'fixture' }] })
    if (!status) throw new Error('offline')

    return new Response(null, { status })
  })
  const key = () => providerChecks('key', input, t.signal)

  assert.deepEqual(await key(), { status: 'key' })
  status = 200
  assert.deepEqual(await key(), { status: 'ok' })
  status = 307
  assert.deepEqual(await key(), { status: 'api' })
  status = 0
  assert.deepEqual(await key(), { status: 'unreached' })
  assert.deepEqual(await providerChecks('list', input, t.signal), {
    status: 'ok',
    models: ['fixture'],
  })
  assert.deepEqual(calls, [...Array<string>(4).fill(`${baseUrl}key`), `${baseUrl}models`])
})

test('a provider error returned with HTTP success cannot validate a key', async (t) => {
  let body = '<html>Sign in</html>'
  const baseUrl = await local(t, (request, response) => {
    response.writeHead(request.headers.authorization ? 200 : 401).end(body)
  })
  const input = { baseUrl, protocol, apiKey } as const

  assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'api' })
  body = JSON.stringify({ error: 'unavailable' })
  assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'api' })
})

test('Impossibl proves the key on its account route and lists only chat models', async (t) => {
  const baseUrl = 'https://api.impossibl.com/v1'
  const input = { baseUrl, protocol, apiKey } as const
  const calls: string[] = []
  let list: () => Response = () =>
    Response.json({
      data: [
        { id: 'vendor/chat', endpoints: ['/v1/chat/completions'] },
        { id: 'impossibl/chat-abliterated', endpoints: ['/v1/chat/completions'] },
        { id: 'vendor/embedding', endpoints: ['/v1/embeddings'] },
        { id: 'vendor/image', endpoints: ['/v1/images/generations'] },
        { id: 'vendor/unknown' },
      ],
    })
  let account = 401

  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(url)
    assert.equal(init.redirect, 'manual')
    assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${apiKey}`)
    if (url === 'https://api.impossibl.com/v1/models') return list()
    assert.equal(url, 'https://api.impossibl.com/v1/account')

    return new Response(null, { status: account })
  })

  assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'key' })
  account = 200
  assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'ok' })
  assert.deepEqual(await providerChecks('list', input, t.signal), {
    status: 'ok',
    models: ['vendor/chat', 'impossibl/chat-abliterated'],
  })
  const fallback = CONNECT_AI_PROVIDERS.find(({ id }) => id === 'impossibl')?.fallbackModels

  assert.ok(fallback?.length)
  list = () => new Response('not json')
  assert.deepEqual(await providerChecks('list', input, t.signal), {
    status: 'ok',
    models: [...fallback],
  })
  list = () => new Response(null, { status: 502 })
  assert.deepEqual(await providerChecks('list', input, t.signal), {
    status: 'ok',
    models: [...fallback],
  })
  list = () => new Response(null, { status: 401 })
  assert.deepEqual(await providerChecks('list', input, t.signal), { status: 'key' })
  list = () => {
    throw new Error('offline')
  }
  assert.deepEqual(await providerChecks('list', input, t.signal), { status: 'unreached' })
  assert.equal(calls.filter((url) => url.endsWith('/v1/account')).length, 2)
})

test('Vercel AI Gateway reads the public list without the key when a restricted key gets 403', async (t) => {
  const baseUrl = 'https://ai-gateway.vercel.sh/v1'
  const input = { baseUrl, protocol, apiKey } as const
  const calls: { url: string; authorization?: string }[] = []
  let proofKeyed = 401
  let proofAnonymous = 401

  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers)
    const authorization = headers.get('authorization') ?? undefined

    calls.push({ url, authorization })
    assert.equal(init.redirect, 'manual')
    if (url === `${baseUrl}/models`) {
      return authorization
        ? new Response(null, { status: 403 })
        : Response.json({ data: [{ id: 'zai/glm-5.3' }, { id: 'openai/gpt-6' }] })
    }
    assert.equal(url, `${baseUrl}/credits`)

    return new Response(null, { status: authorization ? proofKeyed : proofAnonymous })
  })
  assert.deepEqual(await providerChecks('list', input, t.signal), {
    status: 'ok',
    models: ['zai/glm-5.3', 'openai/gpt-6'],
  })
  assert.deepEqual(calls, [
    { url: `${baseUrl}/models`, authorization: `Bearer ${apiKey}` },
    { url: `${baseUrl}/models`, authorization: undefined },
  ])
  assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'key' })
  assert.deepEqual(calls.slice(2), [
    { url: `${baseUrl}/credits`, authorization: `Bearer ${apiKey}` },
  ])
  proofKeyed = 403
  assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'ok' })
  assert.deepEqual(calls.slice(3), [
    { url: `${baseUrl}/credits`, authorization: `Bearer ${apiKey}` },
    { url: `${baseUrl}/credits`, authorization: undefined },
  ])
  proofAnonymous = 200
  assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'api' })
})

test('Concentrate AI reads its chat list up to 4 MB and falls back past it', async (t) => {
  const input = { baseUrl: 'https://api.concentrate.ai/v1', protocol, apiKey } as const
  const padding = 'x'.repeat(1024)
  let rows = 1500

  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(url, 'https://api.concentrate.ai/v1/models?supports.endpoint.chat=true')

    return Response.json({
      data: Array.from({ length: rows }, (_, index) => ({ id: `vendor/model-${index}`, padding })),
    })
  })
  const listed = await providerChecks('list', input, t.signal)

  assert.equal(listed.status, 'ok')
  assert.equal(listed.models?.length, 1000)
  assert.equal(listed.models?.[0], 'vendor/model-0')
  rows = 4500
  assert.deepEqual(await providerChecks('list', input, t.signal), {
    status: 'ok',
    models: [
      ...(CONNECT_AI_PROVIDERS.find(({ id }) => id === 'concentrate')?.fallbackModels ?? []),
    ],
  })
})

class CheckWindow extends EventEmitter {
  mainFrame = { url: 'app://./index.html#/settings' }
  approved = false
  prompts: AppDialogOptions[] = []

  isDestroyed() {
    return false
  }

  approve() {
    this.approved = true
  }
}

mock.module('electron', {
  namedExports: { BrowserWindow: { fromWebContents: (sender: CheckWindow) => sender } },
})
mock.module('../../../app-dialog.ts', {
  namedExports: {
    showAppDialog(sender: CheckWindow, options: AppDialogOptions) {
      sender.prompts.push(options)

      return Promise.resolve(sender.approved)
    },
  },
})
const { modelCheck } = await import('../../../mexerica/model-check.ts')

function proofReply(
  body: string,
  messages: boolean,
  limit: 'max_tokens' | 'max_completion_tokens',
) {
  const input = JSON.parse(body)
  const code = /"([0-9a-f]{16})"/u.exec(input.messages[0].content)?.[1]
  const tool = { name: 'confirm_sample', id: 'fixture-call' }

  assert.ok(code)
  assert.equal(input[limit], 128)
  assert.equal(input.stream, false)
  assert.equal(input.tools.length, 1)
  assert.equal((messages ? input.tools[0] : input.tools[0].function).name, tool.name)
  if (messages) {
    return Response.json({
      role: 'assistant',
      stop_reason: 'tool_use',
      content: [{ ...tool, type: 'tool_use', input: { code } }],
    })
  }

  return Response.json({
    choices: [
      {
        finish_reason: 'tool_calls',
        message: {
          role: 'assistant',
          tool_calls: [
            {
              id: tool.id,
              type: 'function',
              function: { name: tool.name, arguments: JSON.stringify({ code }) },
            },
          ],
        },
      },
    ],
  })
}

const providerCases: { id: string; baseUrl: string; protocol: CompatibleProtocol }[] = [
  ...CONNECT_AI_PROVIDERS,
  { id: 'other-chat', baseUrl: 'https://compatible.invalid/v1', protocol: 'openai-chat' },
  {
    id: 'other-messages',
    baseUrl: 'https://compatible.invalid/v1',
    protocol: 'anthropic-messages',
  },
]

for (const { id, baseUrl, protocol: shape } of providerCases) {
  test(`${id}: a verified catalog and explicit consent are separate from tool proof`, async (t) => {
    const sender = new CheckWindow()
    const event = { sender, senderFrame: sender.mainFrame } as unknown as IpcMainInvokeEvent
    const model = 'fixture-selected'
    const input = { baseUrl, protocol: shape, apiKey, model }
    const run = (action: 'list' | 'key' | 'tools') => modelCheck(event, { ...input, action })
    const messages = shape === 'anthropic-messages'
    const route = messages ? '/messages' : '/chat/completions'
    const list = providerModelList(baseUrl)
    const proof = keyProofUrl(baseUrl)
    const calls: string[] = []
    const originalFetch = globalThis.fetch
    let refused = false
    let offline = false

    authSession.set('fixture-session', 'fixture-owner')
    t.after(() => authSession.set(null, null))
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      if (new URL(url).hostname === '127.0.0.1') return originalFetch(url, init)
      const actualRoute =
        url === list.url
          ? 'list'
          : url === proof
            ? 'proof'
            : url === baseUrl + route
              ? route
              : 'unexpected'
      const header = new Headers(init.headers)
      const credential =
        list.format === 'google' && actualRoute === 'list'
          ? 'x-goog-api-key'
          : messages
            ? 'x-api-key'
            : 'authorization'
      const hasKey = header.has(credential)

      assert.notEqual(actualRoute, 'unexpected')
      assert.equal(header.has(messages ? 'authorization' : 'x-api-key'), false)
      if (messages) assert.equal(header.get('anthropic-version'), '2023-06-01')
      if (hasKey) {
        assert.ok(
          header.get(credential) === (credential === 'authorization' ? `Bearer ${apiKey}` : apiKey),
        )
      }
      calls.push(`${init.method ?? 'GET'} ${actualRoute} ${hasKey ? 'keyed' : 'anonymous'}`)
      if (offline) throw new Error('No simulated provider connection')
      if (actualRoute === route) {
        assert.equal(sender.approved, true)
        assert.ok(hasKey && typeof init.body === 'string' && !init.body.includes(apiKey))
        assert.equal(JSON.parse(init.body).model, model)

        return proofReply(
          init.body,
          messages,
          id === 'openai' ? 'max_completion_tokens' : 'max_tokens',
        )
      }
      if (refused || (!hasKey && !proof)) return new Response(null, { status: 401 })
      if (actualRoute === 'proof') return Response.json({ data: { label: 'fixture' } })
      const ids = ['fixture-alternate', model]

      if (list.format === 'workers')
        return Response.json({
          result: ids.map((name) => ({ name, task: { name: 'Text Generation' } })),
        })
      if (list.format === 'google')
        return Response.json({
          models: ids.map((name) => ({
            name: `models/${name}`,
            supportedGenerationMethods: ['generateContent'],
          })),
        })

      return Response.json({
        data: ids.map((id) => ({
          id,
          api: { 'chat-completions': {} },
          endpoints: ['/v1/chat/completions'],
        })),
      })
    })
    assert.deepEqual(await run('list'), { status: 'ok', models: ['fixture-alternate', model] })
    const proofCalls = proof ? ['GET proof keyed'] : ['GET list keyed', 'GET list anonymous']
    const beforeTools = ['GET list keyed', ...proofCalls]

    assert.deepEqual(await run('key'), { status: 'ok' })
    assert.deepEqual(calls, beforeTools)
    assert.equal(sender.prompts.length, 0)
    assert.deepEqual(await run('tools'), { status: 'cancelled' })
    assert.deepEqual(calls, beforeTools)
    sender.approve()
    assert.deepEqual(await run('tools'), { status: 'ok' })
    assert.equal(sender.prompts.length, 2)
    assert.ok(
      sender.prompts.every(({ detail }) => detail?.includes(model) && !detail.includes(apiKey)),
    )
    assert.deepEqual(calls, [...beforeTools, `POST ${route} keyed`])

    refused = true
    assert.deepEqual(await run('key'), { status: 'key' })
    offline = true
    assert.deepEqual(await run('list'), { status: 'unreached' })
  })
}

test('a listed output type that is not text comes back with the model', async (t) => {
  const baseUrl = await local(t, (_, response) =>
    response.end(
      JSON.stringify({
        data: [
          { id: 'lab/chat', architecture: { output_modalities: ['text'] } },
          { id: 'lab/picture', architecture: { output_modalities: ['image', 'text'] } },
          { id: 'lab/film', architecture: { output_modalities: ['video'] } },
          { id: 'lab/voice', architecture: { output_modalities: ['audio'] } },
          { id: 'lab/plain' },
        ],
      }),
    ),
  )

  assert.deepEqual(await providerChecks('list', { baseUrl, protocol, apiKey }, t.signal), {
    status: 'ok',
    models: ['lab/chat', 'lab/picture', 'lab/film', 'lab/voice', 'lab/plain'],
    kinds: { 'lab/picture': 'image', 'lab/film': 'video', 'lab/voice': 'audio' },
  })
})

test('an OpenAI key without the permission to list models is restricted, not refused', async (t) => {
  const baseUrl = 'https://api.openai.com/v1'
  const input = { baseUrl, protocol, apiKey } as const
  let reply = () =>
    Response.json(
      { error: { message: 'Missing scopes: api.model.read', code: null } },
      { status: 403 },
    )

  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, `${baseUrl}/models`)
    assert.equal(init.method ?? 'GET', 'GET')
    assert.equal(init.body, undefined)

    return reply()
  })
  assert.deepEqual(await providerChecks('list', input, t.signal), { status: 'restricted' })
  assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'restricted' })
  reply = () =>
    Response.json({ error: { code: 'unsupported_country_region_territory' } }, { status: 403 })
  assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'api' })
  reply = () => Response.json({ error: { code: 'invalid_api_key' } }, { status: 401 })
  assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'key' })
  for (const opaque of [
    () => new Response(null, { status: 403 }),
    () => new Response('<html>Forbidden</html>', { status: 403 }),
    () => new Response('{"error":', { status: 403 }),
    () => Response.json({ error: { message: 'Forbidden', code: null } }, { status: 403 }),
    () => Response.json({ message: 'Missing scopes' }, { status: 403 }),
  ]) {
    reply = opaque
    assert.deepEqual(await providerChecks('list', input, t.signal), { status: 'key' })
    assert.deepEqual(await providerChecks('key', input, t.signal), { status: 'key' })
  }
})

test('a 403 stays a refused key where keys carry no permissions', async (t) => {
  const baseUrl = await local(t, (_request, response) => {
    response.writeHead(403).end(JSON.stringify({ error: { message: 'Missing scopes' } }))
  })

  assert.deepEqual(await providerChecks('key', { baseUrl, protocol, apiKey }, t.signal), {
    status: 'key',
  })
})

test('listing and checking a key never send a request that could be charged, on any card', async (t) => {
  const methods = new Set<string>()

  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    methods.add(init.method ?? 'GET')
    assert.equal(init.body, undefined)

    return new Response(null, { status: 401 })
  })
  for (const provider of CONNECT_AI_PROVIDERS) {
    const input = { baseUrl: provider.baseUrl, protocol: provider.protocol, apiKey }

    await providerChecks('list', input, t.signal)
    await providerChecks('key', input, t.signal)
  }
  assert.deepEqual([...methods], ['GET'])
})

test('saving an OpenAI card keeps a restricted key and refuses a wrong one, with no completion', async (t) => {
  let status = 403
  let body: unknown = { error: { message: 'Missing scopes: api.model.read' } }

  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    assert.equal(init.method ?? 'GET', 'GET')

    return Response.json(body, { status })
  })
  const value = {
    baseUrl: 'https://api.openai.com/v1',
    type: 'openai-chat',
    models: ['gpt-6-nova'],
    apiKey,
  } as const
  const card = { card: 'openai', label: 'OpenAI', value }

  assert.equal(await verifiedCard(card as never, t.signal), 'gpt-6-nova')
  body = { error: { message: 'Forbidden' } }
  await assert.rejects(verifiedCard(card as never, t.signal))
  status = 401
  await assert.rejects(verifiedCard(card as never, t.signal))
})
