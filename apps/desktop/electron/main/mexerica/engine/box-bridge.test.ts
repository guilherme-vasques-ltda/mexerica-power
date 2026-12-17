import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { engineVersion } from './inventory.ts'
import { testBoxGuard } from './test-box-guard.ts'

import type { BoxTransport } from './box-bridge.ts'
import type { TestContext } from 'node:test'

const model = 'fixture-model'
const connection = { baseUrl: 'https://upstream.example', protocol: 'openai-chat' as const, model }
const providerKey = 'fixture-key'
const event = 'data: {"fixture":true}\n\n'

const fixture = Buffer.from(`
  process.once('message', ({ origin, protocol, model, box }) => {
    if (box || origin !== 'https://box-provider.invalid' || protocol !== 'openai-chat') process.exit(1)
    process.send({ kind: 'settings', settings: {
      provider: 'mexerica-engine', model, baseUrl: origin, api: 'openai-completions', tools: [],
    } })
    process.once('message', async ({ ticket }) => {
      try {
        const request = (base, key) => fetch(base + '/chat/completions', {
          method: 'POST', headers: { authorization: 'Bearer ' + key },
          body: JSON.stringify({ model }),
        })
        if (await request('https://wrong.example', ticket).then(() => true, () => false))
          process.exit(1)
        const unauthorized = await request(origin, 'not-a-ticket')
        if (unauthorized.status !== 401) process.exit(1)
        await unauthorized.text()
        const response = await request(origin, ticket)
        if (!response.ok) process.exit(1)
        for await (const chunk of response.body)
          process.send({ kind: 'text', text: Buffer.from(chunk).toString() })
        process.send({ kind: 'done', history: [], tokens: 2 })
      } catch (error) {
        process.send({ kind: 'text', text: String(error.stack) })
        process.send({ kind: 'error' })
      }
    })
  })
  process.send({ kind: 'ready', executable: process.execPath, home: process.cwd(), version: '${engineVersion}' })
`)

function setup(t: TestContext): BoxTransport {
  const socketDir = mkdtempSync(join(tmpdir(), 'bx-'))
  const cli = join(socketDir, 'helper')

  t.after(() => rmSync(socketDir, { recursive: true, force: true }))
  writeFileSync(
    cli,
    `#!${process.execPath}
    const assert = require('node:assert/strict')
    const { statSync } = require('node:fs')
    const { createConnection } = require('node:net')
    const { dirname } = require('node:path')
    const [command, path, pid, uid, ...extra] = process.argv.slice(2)
    assert.equal(command, 'engine-box-bridge')
    assert.equal(Number(uid), process.geteuid())
    assert.ok(process.ppid > 1 && Number(pid) > 1)
    assert.equal(extra.length, 0)
    assert.equal(statSync(path).mode & 0o777, 0o600)
    assert.equal(statSync(dirname(path)).mode & 0o777, 0o700)
    const socket = createConnection(path)
    process.stdin.pipe(socket).pipe(process.stdout)
    `,
    { mode: 0o700 },
  )

  return { cli: process.env.MEXERICA_TEST_BOX_CLI || cli, socketDir }
}

test(
  'Box runs the worker over a private Unix socket, using only the configured provider fetch',
  { skip: !testBoxGuard },
  async (t) => {
    assert.ok(testBoxGuard)
    const guard = createRequire(import.meta.url)(testBoxGuard) as {
      protectHost: () => unknown
      checkHost: () => unknown
    }

    assert.equal(guard.protectHost(), true)
    const box = setup(t)
    const direct = t.mock.method(globalThis, 'fetch', () =>
      assert.fail('must not use ordinary fetch'),
    )
    const upstream = t.mock.fn(async (url: string, init: RequestInit) => {
      assert.equal(url, `${connection.baseUrl}/chat/completions`)
      assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${providerKey}`)
      assert.equal(init.body, JSON.stringify({ model }))
      const folder = readdirSync(box.socketDir).find((entry) => entry.startsWith('bridge-'))

      assert.ok(folder)
      assert.equal(statSync(join(box.socketDir, folder), { bigint: true }).mode & 0o777n, 0o700n)

      return new Response(event, { headers: { 'content-type': 'text/event-stream' } })
    })

    t.mock.module('./box-provider.ts', { namedExports: { boxProviderFetch: upstream } })
    t.mock.module('./box-confinement.ts', {
      namedExports: {
        boxConfinementFile: testBoxGuard,
        requireProtectedBoxHost: () => assert.equal(guard.checkHost(), true),
      },
    })
    const { inspectWorker, runTurn } = await import('./turn.ts')
    const launch = {
      home: box.socketDir,
      bytes: fixture,
      tools: [],
      check: () => statSync(box.socketDir),
      box,
    }

    await inspectWorker(launch, connection)
    assert.equal(upstream.mock.callCount(), 0)
    assert.deepEqual(readdirSync(box.socketDir), ['helper'])

    const parts: string[] = []
    const answer = await runTurn(
      { ...launch, ...connection, key: async () => providerKey, signal: AbortSignal.timeout(5000) },
      connection.baseUrl,
      { text: (value) => parts.push(value), prompt: 'fixture', conversation: 'fixture' },
    ).catch((error: unknown) => assert.fail(`${parts.join('')}\n${String(error)}`))

    assert.equal(parts.join(''), event)
    assert.equal(answer.tokens, 2)
    assert.equal(upstream.mock.callCount(), 1)
    assert.equal(direct.mock.callCount(), 0)
    assert.deepEqual(readdirSync(box.socketDir), ['helper'])

    await assert.rejects(
      inspectWorker(
        { ...launch, box: { ...box, cli: join(box.socketDir, 'missing') } },
        connection,
      ),
      /bridge could not start/,
    )
    let program = fixture

    t.mock.module('./profile.ts', { namedExports: { verifiedProgram: () => program } })
    const { startBoxLiveProof } = await import('./box-live-proof.ts')
    const proof = await startBoxLiveProof('fixture', box)

    t.after(() => proof.close())
    const endpoint = join(box.socketDir, 'engine-proof.sock')
    const query = (challenge: string) =>
      new Promise<string>((resolve, reject) => {
        const client = createConnection(endpoint)
        let reply = ''

        client.setEncoding('utf8')
        client.on('data', (part: string) => {
          reply += part
        })
        client.once('error', reject)
        client.once('end', () => resolve(reply))
        client.once('connect', () => client.end(JSON.stringify({ version: 1, challenge })))
      })
    const challenge = 'a'.repeat(64)

    assert.equal(statSync(endpoint).mode & 0o777, 0o600)
    assert.equal(await query('invalid'), '')
    assert.deepEqual(JSON.parse(await query(challenge)), {
      version: 1,
      challenge,
      hostPid: process.pid,
      protected: true,
      pi: true,
    })
    program = Buffer.from('process.exit(1)')
    assert.equal(await query('b'.repeat(64)), '')
    assert.equal(upstream.mock.callCount(), 1)
    assert.equal(direct.mock.callCount(), 0)
    proof.close()
    chmodSync(box.socketDir, 0o750)
    await assert.rejects(inspectWorker(launch, connection), /bridge could not start/)
  },
)
