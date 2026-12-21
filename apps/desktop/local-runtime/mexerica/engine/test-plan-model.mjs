import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  connect,
  message,
  metadata,
} from '../../../electron/main/mexerica/engine/test-transport.ts'
import { topicRelayMeta } from '../../../electron/main/mexerica/engine/topic-relay.ts'

const [back, team, mode, scene, program, legacyRoot] = process.argv.slice(2)
const engine = legacyRoot
  ? pathToFileURL(path.join(legacyRoot, 'apps/desktop/electron/main/mexerica/engine') + path.sep)
  : new URL('../../../electron/main/mexerica/engine/', import.meta.url)
const { EngineHost } = await import(new URL('host.ts', engine))
const { engineTransport } = await import(new URL('transport.ts', engine))
const { vpsEngine } = await import(new URL('vps.ts', engine))
const compatibility = scene === 'old-server' || !!legacyRoot
const topicScope = scene === 'topic' || scene === 'answer' ? scene : undefined
const prefix = ['read', 'refused', 'reverse'].includes(scene)
const plan = 'plugin_propose'
const root = mkdtempSync(path.join(tmpdir(), 'engine-plan-'))
const key = 'test-model-only'
let providerCalls = 0
let planArgs, providerError
let transport, host
const server = createServer(async (req, res) => {
  try {
    assert.equal(req.url, '/v1/chat/completions')
    assert.equal(req.headers.authorization, 'Bearer ' + key)
    const parts = []

    for await (const part of req) parts.push(part)
    const body = JSON.parse(Buffer.concat(parts).toString())
    const tools = body.tools.map((item) => item.function.name)
    const actions = [
      ['channel_read', { channelId: planArgs.chatId }],
      ['channel_post', { channelId: planArgs.chatId, text: 'Fixture reply' }],
      [
        'request_user_decision',
        { title: 'Reply style', body: 'Which style should I use?', options: ['Short', 'Long'] },
      ],
      ['update_self', { instructions: 'Use short replies.' }],
    ]

    const scopeTools = {
      topic: ['send_bot_topic_note', 'cancel_bot_topic_question', 'request_user_decision'],
      answer: ['answer_bot_topic_question'],
    }

    assert.deepEqual(
      tools,
      topicScope
        ? scopeTools[topicScope]
        : [...actions.map(([name]) => name), ...(compatibility ? [] : [plan])],
    )
    assert.ok(!JSON.stringify(body).includes(planArgs.turnKey))
    providerCalls++
    const calls = topicScope
      ? []
      : compatibility
        ? actions.slice(providerCalls - 1, providerCalls)
        : prefix && providerCalls === 1
          ? [['channel_read', scene === 'refused' ? {} : { channelId: planArgs.chatId }]]
          : scene === 'second'
            ? [
                [plan, planArgs.input],
                [plan, planArgs.input],
              ]
            : [[plan, planArgs.input]]

    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = (delta, finish_reason = null) =>
      res.write(
        `data: ${JSON.stringify({
          id: 'chatcmpl-local',
          created: 1,
          model: 'local-demo',
          object: 'chat.completion.chunk',
          choices: [{ index: 0, delta, finish_reason }],
        })}\n\n`,
      )

    send({ role: 'assistant' })
    if (calls.length)
      send({
        tool_calls: calls.map(([name, args], index) => ({
          index,
          id: `call_${providerCalls}_${index}`,
          type: 'function',
          function: { name, arguments: JSON.stringify(args) },
        })),
      })
    else send({ content: 'Confirmado para o teste.' })
    send({}, calls.length ? 'tool_calls' : 'stop')
    res.end('data: [DONE]\n\n')
  } catch (error) {
    providerError = error
    res.writeHead(400).end()
  }
})

try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const baseUrl = `http://127.0.0.1:${server.address().port}/v1`
  const identity = { owner: 'fixture-owner', device: 'fixture-device', server: back }
  const model = 'local-demo'
  let instanceId

  if (mode === 'vps') {
    const offer = {
      kind: 'card',
      model,
      protocol: 'openai-chat',
      baseUrl,
      revision: 'a'.repeat(64),
    }

    transport = vpsEngine({
      root,
      file: program,
      identity,
      current: () => true,
      notify: () => {},
      async read(access) {
        if (!access) return offer
        const response = await fetch(`${back}/agent-sessions/bento/teams/${team}/mcp-tools`, {
          method: 'POST',
          headers: { authorization: `Bearer ${access.token}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'engine_authorize', arguments: { runtimeId: planArgs.runtimeId } },
          }),
        })
        const data = await response.json()

        assert.deepEqual(data.result.structuredContent, { authorized: true })

        return access.issue ? { ...offer, key } : offer
      },
    })
    await transport.refresh()
    instanceId = transport.status().mexericaEngine?.profiles[0].instanceId
  } else {
    const store = new Map()

    host = new EngineHost({
      root,
      file: program,
      identity: () => identity,
      keys: {
        get: async (account) => store.get(account),
        set: async (account, value) => store.set(account, value),
        delete: async (account) => store.delete(account),
      },
    })
    transport = engineTransport(host)
    instanceId = host.create().instanceId
    await host.connect(instanceId, { model, protocol: 'openai-chat', baseUrl }, key)
  }
  assert.ok(instanceId)
  const response = await fetch(`${back}/fixture/${instanceId}`)

  assert.equal(response.status, 200)
  planArgs = await response.json()
  const client = await connect(transport, instanceId)
  const meta = metadata({ NUPHOS_TOKEN: planArgs.token }, team)

  if (topicScope) meta[topicRelayMeta] = { version: 1, scope: topicScope }
  meta['ai.nuphos/session'].env.NUPHOS_SESSION_ID = 'bento'
  const { sessionId } = await client.get('session/new', { _meta: meta })
  const reply = await client.call('session/prompt', message(sessionId, 'Prepare o plano.', meta))

  if (providerError) throw providerError
  assert.deepEqual(reply.result, { stopReason: 'end_turn' })
  assert.equal(providerCalls, compatibility ? 5 : prefix ? 2 : 1)
} finally {
  transport?.close()
  host?.close()
  server.close()
  server.closeAllConnections()
  rmSync(root, { force: true, recursive: true })
}
