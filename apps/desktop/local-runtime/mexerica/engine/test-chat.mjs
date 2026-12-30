import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { EngineHost } from '../../../electron/main/mexerica/engine/host.ts'
import { enginePackage } from '../../../electron/main/mexerica/engine/inventory.ts'
import { engineTransport } from '../../../electron/main/mexerica/engine/transport.ts'
import {
  connect,
  message,
  metadata,
} from '../../../electron/main/mexerica/engine/test-transport.ts'
import { CONNECT_AI_PROVIDERS } from '../../../src/mexerica/connect-ai/catalog.ts'

import { connections, speak, watchProcess } from './test-connection.mjs'

const channelId = randomUUID()
const actions = {
  channel_read: { channelId },
  channel_post: { channelId, text: 'Reply' },
  request_user_decision: { title: 'Style', body: 'Which?', options: ['Short', 'Long'] },
  update_self: { instructions: 'Use short replies.' },
}

async function chat(t, file, kind, scenario) {
  const root = mkdtempSync(path.join(tmpdir(), 'engine-chat-'))
  const identity = { owner: 'owner', device: 'device', server: '' }
  const store = new Map()
  const keys = {
    get: async (account) => store.get(account),
    set: async (account, key) => store.set(account, key),
    delete: async (account) => store.delete(account),
  }
  const watch = watchProcess(t, root)
  const fresh = () => ({ NUPHOS_TOKEN: watch.fresh(), MEXERICA_AI_TOKEN: watch.fresh() })
  const route = connections(root, identity, keys, watch, kind, scenario?.card)
  const host = new EngineHost({
    ...route.options,
    root,
    file,
    keys,
    identity: () => identity,
  })
  const transport = engineTransport(host)
  const protocol = scenario?.protocol ?? (kind === 'card' ? 'anthropic-messages' : 'openai-chat')
  const anth = protocol === 'anthropic-messages'
  const model = scenario?.model ?? 'local-demo'
  const checkRefusals = kind === 'direct' || !!scenario
  let credentials = fresh()
  let calls = 0
  let models = 0
  let retries = 0
  let control, sessionId
  let failed
  let providerRequests = 0
  let offers = 0
  let rejected = false
  const server = createServer((req, res) => {
    void handle(req, res).catch((error) => {
      failed = error
      res.writeHead(400).end()
    })
  })

  async function handle(req, res) {
    if (route.managed && req.url === '/mexerica-ai/capabilities') {
      offers++
      assert.equal(req.method, 'GET')
      assert.ok(req.headers.authorization === 'Bearer ' + route.session)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ mexericaAi: { version: 1, models: ['not-selected', model] } }))
      return
    }

    assert.equal(req.method, 'POST')
    const parts = []
    for await (const part of req) parts.push(part)
    const raw = Buffer.concat(parts).toString()
    assert.ok(watch.clean(raw))
    const body = JSON.parse(raw)
    if (req.url === '/agent-sessions/bot/teams/team/mcp-tools') {
      assert.ok(req.headers.authorization === 'Bearer ' + credentials.NUPHOS_TOKEN)
      if (body.params.name === 'engine_plan_capabilities') {
        assert.deepEqual(body.params.arguments, { versions: [1] })
        res.writeHead(200, { 'content-type': 'application/json' }).end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              isError: true,
              content: [{ type: 'text', text: 'Unknown tool: engine_plan_capabilities' }],
            },
          }),
        )
        return
      }
      const name = Object.keys(actions)[calls]
      assert.deepEqual(body, {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: actions[name] },
      })
      if (checkRefusals && retries === 2 && !models) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              isError: true,
              content: [{ type: 'text', text: 'internal refusal details' }],
            },
          }),
        )
        return
      }
      calls++
      if (calls === 1) {
        const next = fresh()
        await control.get('_openab/session/credentials', {
          sessionId,
          expected: credentials,
          credentials: next,
        })
        credentials = next
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: { content: [{ type: 'text', text: 'accepted-' + name }] },
        }),
      )
      return
    }

    const key = route.managed ? credentials.MEXERICA_AI_TOKEN : route.key()
    const endpoint =
      (scenario?.expectedPrefix ?? '/v1') + (anth ? '/messages' : '/chat/completions')
    providerRequests++
    assert.equal(req.url, (route.managed ? '/mexerica-ai' : '') + endpoint)
    assert.ok(
      anth ? req.headers['x-api-key'] === key : req.headers.authorization === 'Bearer ' + key,
    )
    assert.equal(body.model, model)
    assert.equal(body.stream, true)
    if (rejected) {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: key } }))
      return
    }
    assert.ok(!raw.includes('ignored.invalid'))
    assert.ok(raw.includes('Use short replies.'))
    assert.ok(raw.includes('Use only the four provided actions.'))
    assert.deepEqual(
      body.tools.map((tool) => tool.name ?? tool.function.name),
      Object.keys(actions),
    )
    const actionCase = scenario?.action
    if (actionCase) {
      if (providerRequests === 1 && actionCase.prior)
        return speak(res, anth, 'channel_read', false, actions.channel_read, actionCase.first)
      if (actionCase.first || (actionCase.correctField && providerRequests === 3)) {
        if (actionCase.correctField) {
          const parts = body.messages.flatMap(({ content }) => content)
          assert.ok(parts.some((part) => part?.type === 'tool_result' && part.is_error === true))
        }
        return speak(res, anth)
      }
      return speak(res, anth, 'channel_post', false, actionCase.input, actionCase)
    }
    if (checkRefusals && !models) {
      // A malformed argument and a declined call must both leave this turn usable.
      assert.ok(!raw.includes('internal refusal details'))
      assert.equal(raw.split('Action declined.').length - 1, retries)
      if (retries < 2) {
        const input = retries === 0 ? { channelId: 'invalid' } : actions.channel_read
        retries++
        return speak(res, anth, 'channel_read', false, input)
      }
    }
    if (models > 0) assert.ok(raw.includes('accepted-' + Object.keys(actions)[models - 1]))
    const action = Object.keys(actions)[models++]
    await speak(res, anth, action, false, actions[action])
  }

  t.after(() => {
    transport.close()
    host.close()
    server.close()
    server.closeAllConnections()
    rmSync(root, { force: true, recursive: true })
  })
  server.listen(0, 'localhost')
  await once(server, 'listening')
  identity.server = 'http://localhost:' + server.address().port
  const { instanceId } = host.create()
  await route.connect(host, instanceId, {
    protocol,
    baseUrl: identity.server + (scenario?.prefix ?? '/v1'),
    model,
    models: scenario ? ['not-selected', model] : undefined,
  })
  const client = await connect(transport, instanceId)
  control = await connect(transport, instanceId, 'control')
  const meta = metadata(credentials)
  sessionId = (await client.get('session/new', { _meta: meta })).sessionId
  if (scenario) {
    const previousOffers = offers
    const missing = metadata({})
    const wrongScope = metadata(credentials, 'other-team')
    const wrongModel = { ...meta, 'ai.nuphos/runtimeDefaults': { model: 'not-selected' } }
    const missingManagedGrant = metadata({ NUPHOS_TOKEN: credentials.NUPHOS_TOKEN })
    for (const invalid of [
      missing,
      wrongScope,
      wrongModel,
      ...(route.managed ? [missingManagedGrant] : []),
    ]) {
      const reply = await client.call('session/prompt', message(sessionId, 'not allowed', invalid))
      assert.ok(reply.error && watch.clean(JSON.stringify(reply)))
    }
    if (failed) throw failed
    assert.equal(providerRequests, 0)
    assert.equal(calls, 0)
    assert.equal(offers, previousOffers)
  }
  const result = await client.call('session/prompt', message(sessionId, 'chat ' + channelId, meta))
  if (failed) throw failed
  if (scenario?.action) {
    const { prior, correctField, first } = scenario.action
    if (correctField || first) {
      assert.deepEqual(result.result, { stopReason: 'end_turn' })
      assert.equal(result.error, undefined)
    } else {
      assert.equal(result.result, undefined)
      const warning = prior
        ? ' An earlier action may already have run. Check the conversation before sending again.'
        : ''
      assert.deepEqual(result.error, {
        code: -32003,
        message: `The AI returned an incomplete or invalid action.${warning}`,
        data: { kind: prior ? 'invalid_messages_action_after_tool' : 'invalid_messages_action' },
      })
    }
    assert.equal(providerRequests, correctField ? 3 : prior ? 2 : 1)
    assert.equal(calls, prior ? 1 : 0)
    assert.ok(watch.clean(JSON.stringify(client.updates)))
    watch.verify()
    return
  }
  assert.deepEqual(result.result, { stopReason: 'end_turn' })
  assert.equal(calls, 4)
  assert.equal(models, 5)
  assert.equal(providerRequests, checkRefusals ? 7 : 5)
  assert.ok(watch.clean(JSON.stringify(client.updates)))
  assert.deepEqual(
    client.updates.flatMap(({ params }) => params.update?.content?.text ?? []),
    ['alpha', 'beta'],
  )
  if (scenario) {
    const noCredentials = await client.call(
      'session/prompt',
      message(sessionId, 'cannot reuse the last turn', metadata({})),
    )
    assert.ok(noCredentials.error && watch.clean(JSON.stringify(noCredentials)))
    assert.equal(providerRequests, 7)
    rejected = true
    const reply = await client.call(
      'session/prompt',
      message(sessionId, 'provider refused', metadata(credentials)),
    )
    if (failed) throw failed
    assert.ok(reply.error && watch.clean(JSON.stringify(reply)))
    assert.ok(watch.clean(JSON.stringify(client.updates)))
    assert.equal(providerRequests, 8)
    assert.equal(calls, 4)
  }
  watch.verify()
  t.diagnostic('Verified chat worker SHA-256 ' + enginePackage.sha256)
}

// Allow the same wall time for translated Electron processes as for the other real-library flows.
export const flowTimeout = process.platform === 'darwin' && process.arch === 'x64' ? 180000 : 30000

export function chatSessions(file) {
  for (const action of [
    { label: 'fails once for truncated JSON', input: '{"channelId":"example","text":"hi"' },
    { label: 'fails once if the stream cuts mid-action', input: actions.channel_post, stop: null },
    {
      label: 'fails once if the token limit cuts the action',
      input: actions.channel_post,
      stop: 'max_tokens',
    },
    {
      label: 'fails once on provider schema failure',
      input: actions.channel_post,
      stop: 'schema_enforcement_failed',
    },
    { label: 'warns about a prior action on failure', prior: true, input: '{"text":"short"' },
    {
      label: 'can recover from a missing field after a valid action',
      prior: true,
      input: { channelId },
      correctField: true,
    },
    {
      label: 'accepts end_turn and a late block close from a compatible service',
      prior: true,
      first: { stop: 'end_turn', lateBlock: true },
    },
  ])
    test(`Messages ${action.label}`, { timeout: flowTimeout }, (t) =>
      chat(t, file, 'direct', { protocol: 'anthropic-messages', action }),
    )

  for (const kind of ['direct', 'card', 'managed'])
    test(
      'ACP ' + kind + ' streams with exactly four text actions and a credential renewal',
      { timeout: flowTimeout },
      (t) => chat(t, file, kind),
    )

  const cards = [
    ['maritaca', '/api', 'S5-br-sp'],
    ['fireworks', '/inference/v1', 'accounts/fixture/models/chat'],
    ['kimi', '/v1', 'kimi-fixture'],
    ['glm', '/api/paas/v4', 'glm-fixture'],
    ['openrouter', '/api/v1', 'fixture/selected'],
  ].map(([card, expectedPrefix, model]) => {
    const preset = CONNECT_AI_PROVIDERS.find(({ id }) => id === card)
    assert.equal(preset?.protocol, 'openai-chat', card)
    return {
      label: card,
      card,
      protocol: preset.protocol,
      prefix: new URL(preset.baseUrl).pathname,
      expectedPrefix,
      model,
    }
  })
  for (const scenario of [
    ...cards,
    { label: 'other Chat', card: 'other', protocol: 'openai-chat', model: 'chat-fixture' },
    {
      label: 'other Messages',
      card: 'other',
      protocol: 'anthropic-messages',
      model: 'messages-fixture',
    },
    { label: 'managed Mexerica AI', protocol: 'openai-chat', model: 'managed-fixture' },
  ])
    test(
      `ACP provider matrix: ${scenario.label}, selected model, turn authorization and refusals`,
      { timeout: flowTimeout },
      (t) => chat(t, file, scenario.card ? 'card' : 'managed', scenario),
    )

  for (const [card, model] of [
    ['impossibl', 'impossibl/fixture-abliterated'],
    ['concentrate', 'fixture-chat'],
  ]) {
    const preset = CONNECT_AI_PROVIDERS.find(({ id }) => id === card)
    assert.equal(preset?.protocol, 'openai-chat', card)
    test(
      `ACP direct ${preset.name} connection streams tools with its selected model and refusals`,
      { timeout: flowTimeout },
      (t) =>
        chat(t, file, 'direct', {
          label: card,
          protocol: preset.protocol,
          prefix: new URL(preset.baseUrl).pathname,
          model,
        }),
    )
  }
}
