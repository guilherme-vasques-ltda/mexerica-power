import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { text } from 'node:stream/consumers'

import { measure } from './measure.mjs'
import { speak } from './test-connection.mjs'

const prompt = 'Read the channel once and summarize its most recent message.'
const result = 'Sample channel response'
const model = 'local-demo'

async function runPair({ EngineHost, file, version }, count, round) {
  const root = mkdtempSync(path.join(tmpdir(), 'engine-benchmark-'))
  const store = new Map()
  const key = randomUUID()
  let requests = 0
  let bytes = 0
  let calls = 0
  const server = createServer(async (req, res) => {
    try {
      assert.ok(req.method === 'POST' && req.url === '/v1/chat/completions')
      assert.ok(req.headers.authorization === 'Bearer ' + key)
      const raw = await text(req)
      const body = JSON.parse(raw)

      assert.ok(!raw.includes(key) && body.stream && body.model === model)
      assert.deepEqual(
        body.tools.map((tool) => tool.function.name),
        ['channel_read'],
      )
      const users = body.messages.filter((m) => m.role === 'user')

      assert.equal(users.length, 1)
      assert.ok(JSON.stringify(users[0]).includes(prompt))
      const read = body.messages.at(-1).role === 'tool'

      assert.equal(raw.includes(result), read)
      requests++
      bytes += Buffer.byteLength(raw)
      await speak(res, false, read ? null : 'channel_read', false)
    } catch {
      res.destroy()
    }
  })
  const identity = { owner: 'demo', device: 'sample', server: 'https://example.invalid' }
  const host = new EngineHost({
    root,
    file,
    identity: () => identity,
    keys: {
      get: async (account) => store.get(account),
      set: async (account, value) => store.set(account, value),
      delete: async (account) => store.delete(account),
    },
    tools: [
      {
        name: 'channel_read',
        description: 'Read one sample message.',
        parameters: { type: 'object', properties: {} },
        run: async () => {
          calls++
          return result
        },
      },
    ],
  })
  try {
    server.listen(0, 'localhost')
    await once(server, 'listening')
    const config = {
      protocol: 'openai-chat',
      model,
      baseUrl: 'http://localhost:' + server.address().port + '/v1',
    }
    const ids = Array.from({ length: count }, () => host.create().instanceId)

    await Promise.all(ids.map((id) => host.connect(id, config, key)))
    const rows = []
    for (const phase of ['cold', 'warm']) {
      requests = bytes = calls = 0
      // Warm reuses the profile and host, but starts a fresh conversation of the same size.
      const measurement = await measure(root, count, () =>
        Promise.all(
          ids.map(async (id) => {
            const chunks = []

            await host.turn(id, {
              prompt,
              conversation: phase,
              text: (part) => chunks.push(part),
              signal: AbortSignal.timeout(45_000),
            })
            assert.deepEqual(chunks, ['alpha', 'beta'])
          }),
        ),
      )
      assert.equal(requests, count * 2)
      assert.equal(calls, count)
      rows.push({
        version,
        round,
        count,
        phase,
        ...measurement,
        requestBytesPerTask: bytes / count,
      })
    }
    // Probe afterwards so its own worker cannot warm up either measurement.
    for (const id of ids) {
      const probe = await host.probe(id)

      assert.equal(probe.version, version)
      assert.deepEqual(probe.models, [model])
      assert.equal(probe.origin, 'embedded')
      assert.equal(probe.tokens, 60)
    }

    return rows
  } finally {
    host.close()
    store.clear()
    server.close()
    server.closeAllConnections()
    rmSync(root, { force: true, recursive: true })
  }
}

export function summarize(rows) {
  const metrics = ['readyMs', 'elapsedMs', 'workerCpuMs', 'peakRssKiB', 'requestBytesPerTask']
  const groups = Map.groupBy(rows, (row) => [row.version, row.count, row.phase].join('/'))

  return Array.from(groups.values(), (group) => {
    const { version, count, phase } = group[0]
    const medians = {}

    for (const row of group) {
      assert.equal(row.workerTokens.length, count)
      assert.ok(
        row.workerTokens.every((tokens) => tokens === 30),
        'Unexpected usage per task',
      )
    }

    assert.deepEqual(
      group.map((r) => r.round),
      [1, 2, 3],
    )
    for (const metric of metrics) {
      const values = group.map((r) => r[metric]).sort((a, b) => a - b)

      assert.ok(values.every((n) => Number.isFinite(n) && n > 0))
      medians[metric] = Math.round(values[1] * 100) / 100
    }

    return { version, count, phase, ...medians, fixtureTokensPerTask: group[0].workerTokens[0] }
  })
}

export async function benchmark(before, after) {
  const rows = []

  for (const round of [1, 2, 3]) {
    for (const count of [1, 5]) {
      for (const bundle of round === 2 ? [after, before] : [before, after]) {
        rows.push(...(await runPair(bundle, count, round)))
      }
    }
  }
  const medians = summarize(rows)
  assert.equal(medians.length, 8)

  return { model, tool: 'channel_read', medians, rows }
}
