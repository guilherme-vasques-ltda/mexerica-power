// Run explicitly after the development build. No PATH lookup or package installation.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

import { EngineHost } from '../../../electron/main/mexerica/engine/host.ts'
import { enginePackage, engineVersion } from '../../../electron/main/mexerica/engine/inventory.ts'
import { ProjectCatalog } from '../../../electron/project-memory/catalog.ts'

const file = fileURLToPath(
  new URL('../../../node_modules/.cache/mexerica-engine/core.mjs', import.meta.url),
)
const speak = async (res, anth, tool, wait) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
  const send = (type, obj) =>
    res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...obj }) + '\n\n')
  const chat = (delta, reason = null) =>
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'chatcmpl-demo',
          model: 'local-demo',
          created: 1,
          object: 'chat.completion.chunk',
          choices: [{ index: 0, delta, finish_reason: reason }],
          ...(reason && { usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }),
        }) +
        '\n\n',
    )
  const block = (d) => send('content_block_delta', { index: 0, delta: d })
  if (anth) {
    send('message_start', {
      message: {
        id: 'msg_demo',
        type: 'message',
        role: 'assistant',
        content: [],
        model: 'local-demo',
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 1 },
      },
    })
    send('content_block_start', {
      index: 0,
      content_block: tool
        ? { type: 'tool_use', id: 'toolu_demo', name: tool, input: {} }
        : { type: 'text', text: '' },
    })
  } else chat({ role: 'assistant' })
  if (tool) {
    if (anth) block({ type: 'input_json_delta', partial_json: '{}' })
    else
      chat({
        tool_calls: [
          {
            index: 0,
            id: 'call_demo',
            type: 'function',
            function: { name: tool, arguments: '{}' },
          },
        ],
      })
  } else {
    const text = (v) => (anth ? block({ type: 'text_delta', text: v }) : chat({ content: v }))
    text('alpha')
    await delay(wait ? 850 : 35)
    text('beta')
  }
  if (anth) {
    send('content_block_stop', { index: 0 })
    send('message_delta', {
      delta: { stop_reason: tool ? 'tool_use' : 'end_turn', stop_sequence: null },
      usage: { output_tokens: 5 },
    })
    send('message_stop', {})
  } else {
    chat({}, tool ? 'tool_calls' : 'stop')
    res.write('data: [DONE]\n\n')
  }
  res.end()
}
for (const protocol of ['openai-chat', 'anthropic-messages']) {
  test(
    'verified Pi library through the local ' + protocol + ' bridge',
    { timeout: 30000 },
    async (t) => {
      const root = mkdtempSync(path.join(tmpdir(), 'engine-'))
      const identity = { owner: 'owner', device: 'device', server: 'https://example.invalid' }
      const catalog = new ProjectCatalog(path.join(root, 'projects'))
      const store = new Map()
      const keys = {
        get: async (k) => store.get(k),
        set: async (k, v) => store.set(k, v),
        delete: async (k) => store.delete(k),
      }
      let calls = 0
      const host = new EngineHost({
        root,
        file,
        keys,
        identity: () => identity,
        tools: [
          {
            name: 'list_projects',
            description: 'List local projects',
            parameters: { type: 'object', properties: {} },
            run: async (_args, signal) => {
              calls++
              const projects = catalog.list({
                api: identity.server,
                userId: identity.owner,
                teamId: 'demo',
                signal,
              })
              return 'project-count=' + projects.length
            },
          },
        ],
      })
      const { instanceId: id } = host.create()
      const anth = protocol === 'anthropic-messages'
      let key = randomBytes(25).toString('hex')
      let mode,
        seen,
        echo,
        prior,
        missing,
        bad = false
      const srv = createServer(async (req, res) => {
        const parts = []
        for await (const part of req) parts.push(part)
        const raw = Buffer.concat(parts).toString()
        const body = JSON.parse(raw)
        const names = (body.tools ?? []).map((tool) => tool.name ?? tool.function.name)
        if (
          body.model !== 'local-demo' ||
          !body.stream ||
          raw.includes(key) ||
          names.join() !== 'list_projects'
        )
          bad = true
        if (
          (anth ? req.headers['x-api-key'] : req.headers.authorization) !==
          (anth ? key : 'Bearer ' + key)
        )
          bad = true
        if (raw.includes('project-count=0')) echo = true
        if (mode === 'restore' && raw.includes('project-count=0')) prior = true
        if (mode === 'unknown' && raw.includes('unregistered_demo') && seen > 0) missing = true
        const tool =
          seen++ === 0
            ? mode === 'tool'
              ? 'list_projects'
              : mode === 'unknown'
                ? 'unregistered_demo'
                : null
            : null
        await speak(res, anth, tool, mode === 'cancel')
      })
      t.after(() => {
        host.close()
        srv.close()
        srv.closeAllConnections()
        rmSync(root, { recursive: true, force: true })
      })
      srv.listen(0, 'localhost')
      await once(srv, 'listening')
      const config = {
        protocol,
        model: 'local-demo',
        baseUrl: 'http://localhost:' + srv.address().port + '/v1',
      }

      await assert.rejects(host.probe(id), /Connect/)
      await host.connect(id, config, key)
      assert.equal((await host.probe(id)).version, engineVersion)
      let tokens = 0
      for (mode of ['first', 'tool', 'cancel', 'restore', 'unknown', 'new-account']) {
        seen = 0
        echo = prior = missing = false
        const abort = new AbortController()
        const chunks = []
        if (mode === 'restore') await host.restart(id)
        if (mode === 'new-account') {
          tokens = 0
          key = randomBytes(25).toString('hex')
          await host.connect(id, config, key)
        }
        const turn = host.turn(id, {
          conversation: 'demo',
          prompt: mode,
          signal: abort.signal,
          text: (part) => {
            chunks.push(part)
            if (mode === 'cancel') abort.abort()
          },
        })
        if (mode === 'cancel') await assert.rejects(turn, { name: 'AbortError' })
        else await turn
        assert.deepEqual(chunks, mode === 'cancel' ? ['alpha'] : ['alpha', 'beta'])
        assert.equal(bad, false)
        if (mode !== 'cancel') tokens += seen * 15
        assert.equal((await host.probe(id)).tokens, tokens)
        if (mode === 'tool') assert.ok(echo)
        if (mode === 'restore') assert.ok(prior)
        if (mode === 'unknown') assert.ok(missing)
        if (mode === 'new-account') assert.ok(!echo)
        assert.equal(calls, mode === 'first' ? 0 : 1)
        assert.equal(seen, mode === 'tool' || mode === 'unknown' ? 2 : 1)
      }
      for (const name of readdirSync(root, { recursive: true })) {
        if (name.endsWith('origin.json'))
          assert.equal(readFileSync(path.join(root, name), 'utf8').includes(key), false)
      }
      await host.signOut(id)
      await assert.rejects(host.restart(id), /Connect/)
      await host.remove(id)
      assert.equal(store.size, 0)
      t.diagnostic(
        'Pi ' +
          engineVersion +
          ' SHA-256 ' +
          enginePackage.sha256 +
          ' • stream, projects, cancel, resume, unknown tool, switch OK',
      )
    },
  )
}
