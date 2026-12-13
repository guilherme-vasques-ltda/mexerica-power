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

import { connections, speak, watchProcess } from './test-connection.mjs'

const channelId = randomUUID()
const actions = {
  channel_read: { channelId },
  channel_post: { channelId, text: 'Reply' },
  request_user_decision: { title: 'Style', body: 'Which?', options: ['Short', 'Long'] },
  update_self: { instructions: 'Use short replies.' },
}

async function chat(t, file, kind) {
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
  const route = connections(root, identity, keys, watch, kind)
  const host = new EngineHost({
    ...route.options,
    root,
    file,
    keys,
    identity: () => identity,
  })
  const transport = engineTransport(host)
  const anth = kind === 'card'
  let credentials = fresh()
  let calls = 0
  let models = 0
  let retries = 0
  let control, sessionId
  let failed

  const server = createServer((req, res) => {
    void handle(req, res).catch((error) => {
      failed = error
      res.writeHead(400).end()
    })
  })

  async function handle(req, res) {
    if (route.managed && req.url === '/mexerica-ai/capabilities') {
      assert.ok(req.headers.authorization === 'Bearer ' + route.session)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ mexericaAi: { version: 1, models: ['local-demo'] } }))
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
      const name = Object.keys(actions)[calls]
      assert.deepEqual(body, {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: actions[name] },
      })
      if (kind === 'direct' && retries === 2 && !models) {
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
    const endpoint = anth ? '/v1/messages' : '/v1/chat/completions'
    assert.equal(req.url, (route.managed ? '/mexerica-ai' : '') + endpoint)
    assert.ok(
      anth ? req.headers['x-api-key'] === key : req.headers.authorization === 'Bearer ' + key,
    )
    assert.ok(!raw.includes('ignored.invalid'))
    assert.ok(raw.includes('Use short replies.'))
    assert.ok(raw.includes('Use only the four provided actions.'))
    assert.deepEqual(
      body.tools.map((tool) => tool.name ?? tool.function.name),
      Object.keys(actions),
    )
    if (kind === 'direct' && !models) {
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
    protocol: anth ? 'anthropic-messages' : 'openai-chat',
    baseUrl: identity.server + '/v1',
    model: 'local-demo',
  })
  const client = await connect(transport, instanceId)
  control = await connect(transport, instanceId, 'control')
  const meta = metadata(credentials)
  sessionId = (await client.get('session/new', { _meta: meta })).sessionId
  const result = await client.call('session/prompt', message(sessionId, 'chat ' + channelId, meta))

  if (failed) throw failed
  assert.deepEqual(result.result, { stopReason: 'end_turn' })
  assert.equal(calls, 4)
  assert.equal(models, 5)
  assert.ok(watch.clean(JSON.stringify(client.updates)))
  assert.deepEqual(
    client.updates.flatMap(({ params }) => params.update?.content?.text ?? []),
    ['alpha', 'beta'],
  )
  watch.verify()
  t.diagnostic('Verified chat worker SHA-256 ' + enginePackage.sha256)
}

// Allow the same wall time for translated Electron processes as for the other real-library flows.
export const flowTimeout = process.platform === 'darwin' && process.arch === 'x64' ? 180000 : 30000

export function chatSessions(file) {
  for (const kind of ['direct', 'card', 'managed'])
    test(
      'ACP ' + kind + ' streams with exactly four text actions and a credential renewal',
      { timeout: flowTimeout },
      (t) => chat(t, file, kind),
    )
}
