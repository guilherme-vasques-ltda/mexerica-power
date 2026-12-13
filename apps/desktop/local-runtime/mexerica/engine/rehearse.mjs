import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { speak } from './test-connection.mjs'

const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
const conversation = 'rehearsal'

// Only the simulated chat server keeps published replies between installations.
function fixture() {
  const published = []
  const prompts = []
  let requests = 0
  let reads = 0
  let expected
  const server = createServer(async (req, res) => {
    try {
      if (req.method === 'GET' && req.url === '/chat') {
        reads++
        res.end(JSON.stringify(published))
        return
      }
      requests++
      assert.ok(req.method === 'POST' && req.url === '/v1/chat/completions')
      assert.ok(req.headers.authorization === 'Bearer ' + expected.key)
      const parts = []
      for await (const part of req) parts.push(part)
      const raw = Buffer.concat(parts).toString()
      assert.ok(!raw.includes(expected.key) && raw.includes(expected.prompt))
      assert.ok(prompts.every((old) => !raw.includes(old)))
      const body = JSON.parse(raw)
      assert.ok(body.model === 'local-demo' && body.stream)
      const recovered = body.messages.some((message) => message.role === 'tool')
      for (const entry of published) assert.equal(raw.includes(entry), recovered)
      const tool = published.length && !recovered ? 'channel_read' : null
      await speak(res, false, tool, false)
    } catch {
      if (res.headersSent) res.destroy()
      else res.writeHead(400).end()
    }
  })

  return {
    server,
    count: () => requests,
    async respond(host, profile) {
      const { id, key, revision } = profile
      const prompt = randomUUID()
      expected = { prompt, key }
      const chunks = []
      const initial = requests
      const previousReads = reads
      await host.turn(id, {
        revision,
        conversation,
        prompt,
        text: (part) => chunks.push(part),
        signal: AbortSignal.timeout(45_000),
      })
      assert.deepEqual(chunks, ['alpha', 'beta'])
      assert.equal(requests - initial, published.length ? 2 : 1)
      assert.equal(reads - previousReads, published.length ? 1 : 0)
      assert.ok((await host.runtime(id)).alive(conversation))
      assert.ok((await host.probe(id)).tokens > 0)
      prompts.push(prompt)
      published.push('reply-' + randomUUID() + '-' + chunks.join(''))
      expected = undefined
    },
  }
}

async function bind(host, config, id = host.create().instanceId) {
  const key = randomUUID()
  await host.connect(id, config, key)
  const { revision } = await host.runtime(id)
  assert.ok(revision)

  return { id, key, revision }
}

async function verify(host, profile, identity, version) {
  const runtime = await host.runtime(profile.id)
  assert.ok(runtime.revision === profile.revision)
  assert.ok(Object.entries(identity).every(([key, value]) => runtime.identity[key] === value))
  assert.ok(!runtime.alive(conversation))
  const status = await host.probe(profile.id)
  assert.equal(status.provider, 'mexerica-engine')
  assert.equal(status.origin, 'embedded')
  assert.equal(status.version, version)
  assert.equal(status.tokens, 0)
}

async function rejectDamage(bundle, options, id, service) {
  const file = path.join(options.root, 'damaged.mjs')
  const bytes = readFileSync(bundle.file)
  bytes[0] ^= 1
  writeFileSync(file, bytes, { flag: 'wx', mode: 0o400 })
  const host = new bundle.EngineHost({ ...options, file })
  const initial = service.count()
  try {
    await assert.rejects(
      host.turn(id, { conversation, prompt: 'test', text: () => assert.fail() }),
      /could not be verified/,
    )
    assert.equal(service.count(), initial)
  } finally {
    host.close()
  }
}

export async function rehearse(before, after) {
  const service = fixture()
  const { server } = service
  const store = new Map()
  const root = mkdtempSync(path.join(tmpdir(), 'engine-rehearsal-'))
  try {
    server.listen(0, 'localhost')
    await once(server, 'listening')
    const url = 'http://localhost:' + server.address().port
    const identity = { owner: 'demo', device: 'demo', server: url }
    const config = { protocol: 'openai-chat', model: 'local-demo', baseUrl: url + '/v1' }
    const options = {
      root,
      identity: () => identity,
      keys: {
        get: async (account) => store.get(account),
        set: async (account, value) => store.set(account, value),
        delete: async (account) => store.delete(account),
      },
      tools: [
        {
          name: 'channel_read',
          description: 'Read published replies',
          parameters: { type: 'object', properties: {} },
          run: async (_, signal) => {
            const res = await fetch(url + '/chat', { signal, redirect: 'error' })
            assert.ok(res.ok)
            return res.text()
          },
        },
      ],
    }
    const steps = []
    let primary
    let second
    for (const [phase, bundle] of Object.entries({ before, upgrade: after, rollback: before })) {
      const { EngineHost, file, version, sha256 } = bundle
      assert.equal(digest(file), sha256)
      const host = new EngineHost({ ...options, file })
      const initial = service.count()
      try {
        if (phase === 'before') primary = await bind(host, config)
        await verify(host, primary, identity, version)
        await service.respond(host, primary)
        if (phase === 'upgrade') {
          const saved = primary
          primary = await bind(host, config, saved.id)
          assert.ok(primary.revision !== saved.revision)
          await verify(host, primary, identity, version)
          await service.respond(host, primary)
          second = await bind(host, config)
          assert.ok(second.id !== primary.id && store.size === 2)
        }
        if (phase === 'rollback') {
          await verify(host, second, identity, version)
          await service.respond(host, second)
        }
        steps.push({ phase, version, sha256, requests: service.count() - initial })
      } finally {
        host.close()
      }
    }
    await rejectDamage(after, options, primary.id, service)
    return {
      steps,
      origin: 'embedded',
      identityPreserved: true,
      bindingRenewed: true,
      secondProfileRestored: true,
      sessionReset: true,
      conversationRecovered: true,
      corruptionRejected: true,
    }
  } finally {
    store.clear()
    server.close()
    server.closeAllConnections()
    rmSync(root, { recursive: true, force: true })
  }
}
