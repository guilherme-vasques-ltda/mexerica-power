import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { returnPoints } from './return-point.ts'
import { config, setup } from './test-host.ts'
import { connect, message, metadata } from './test-transport.ts'

import type { TestContext } from 'node:test'

const { EngineHost } = await import('./host.ts')
const { engineTransport } = await import('./transport.ts')

const hour = 60 * 60 * 1000
// Reversible and unreadable at a glance, as the OS cipher is; the tests never reach a keychain.
const cipher = {
  seal: (value: string) => Buffer.from(Buffer.from(value).map((byte) => byte ^ 0x5a)),
  open: (value: Buffer) => Buffer.from(value.map((byte) => byte ^ 0x5a)).toString(),
}
const points = (options: Partial<Parameters<typeof returnPoints>[0]> = {}) =>
  returnPoints({ build: '1.0.0', cipher: () => cipher, ...options })

async function desktop(t: TestContext) {
  const engine = setup(t, { returnPoints: points() })
  const { root, keys, file, identity, id, profile } = engine
  const meta = metadata({ NUPHOS_TOKEN: randomUUID() })
  const folder = path.join(profile.folder, 'return-points')

  await engine.host.connect(id, config, randomUUID())
  /** A new process over the same profile: nothing in memory survives from the last one. */
  const start = async (host = engine.host) => {
    const transport = engineTransport(host)
    const client = await connect(transport, id)

    const quit = () => {
      transport.close()
      host.close()
    }

    t.after(() => transport.close())

    return { host, client, quit }
  }
  const restart = (options: Partial<Parameters<typeof returnPoints>[0]> = {}, who = identity) => {
    const host = new EngineHost({
      root,
      keys,
      file,
      identity: () => who,
      returnPoints: points(options),
    })

    t.after(() => host.close())

    return start(host)
  }
  const saved = () => (existsSync(folder) ? readdirSync(folder) : [])

  return { ...engine, meta, folder, saved, start, restart }
}

type Client = Awaited<ReturnType<typeof connect>>
const texts = (client: Client) =>
  client.updates.flatMap(({ params }) => params.update?.content?.text ?? [])
const alive = async (client: Client, sessionId: string, meta: ReturnType<typeof metadata>) => {
  const reply = await client.get('session/resume', { sessionId, _meta: meta })

  return (reply._meta as Record<string, unknown>)['dev.openab/sessionAlive']
}

async function talked(t: TestContext) {
  const app = await desktop(t)
  const first = await app.start()
  const { sessionId } = await first.client.get('session/new', { _meta: app.meta })

  assert.ok(typeof sessionId === 'string')
  await first.client.get('session/prompt', message(sessionId, 'fictitious secret', app.meta))

  return { ...app, first, sessionId }
}

test('a restart returns to the exact context and runs nothing until the next message', async (t) => {
  const { first, folder, meta, restart, saved, sessionId } = await talked(t)

  assert.equal(saved().length, 1)
  assert.ok(!readFileSync(path.join(folder, saved()[0])).includes('fictitious secret'))
  first.quit()
  const { client, host } = await restart()

  assert.equal(await alive(client, sessionId, meta), true)
  assert.deepEqual(client.updates, [])
  assert.equal((await host.probe(path.basename(path.dirname(folder)))).tokens, 0)
  await client.get('session/prompt', message(sessionId, 'continue', meta))
  assert.deepEqual(texts(client), ['["fictitious secret"]', 'continue'])
})

test('a turn cut short by a crash or by Stop leaves no point to resume from', async (t) => {
  const { first, meta, restart, saved, sessionId } = await talked(t)
  const stalled = first.client.call('session/prompt', message(sessionId, 'stall', meta))

  while (!texts(first.client).includes('["fictitious secret"]'))
    await new Promise((resolve) => setTimeout(resolve, 5))
  assert.deepEqual(saved(), [])
  const crashed = await restart()

  assert.equal(await alive(crashed.client, sessionId, meta), false)
  first.client.socket.send(
    JSON.stringify({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } }),
  )
  assert.deepEqual((await stalled).result, { stopReason: 'cancelled' })
  assert.deepEqual(saved(), [])
})

test('another chat, app version or connection never opens the point', async (t) => {
  const { first, host, id, meta, restart, saved, sessionId } = await talked(t)

  first.quit()
  const otherTeam = await restart()

  assert.equal(
    await alive(otherTeam.client, sessionId, metadata({ NUPHOS_TOKEN: randomUUID() }, 'other')),
    false,
  )
  assert.deepEqual(saved(), [])
  const again = await restart()

  await again.client.get('session/close', { sessionId }).catch(() => {})
  const { sessionId: next } = await again.client.get('session/new', { _meta: meta })

  assert.ok(typeof next === 'string')
  await again.client.get('session/prompt', message(next, 'hello', meta))
  again.quit()
  const updated = await restart({ build: '1.0.1' })

  assert.equal(await alive(updated.client, next, meta), false)
  await updated.client.get('session/prompt', message(next, 'hello', meta))
  assert.equal(saved().length, 1)
  await host.connect(id, config, randomUUID())
  assert.deepEqual(saved(), [])
})

test('an official OpenAI chat keeps no point: the server sends its transcript again', async (t) => {
  const { host, id, meta, saved, start } = await desktop(t)

  await host.connect(id, { ...config, baseUrl: 'https://api.openai.com/v1' }, randomUUID())
  const { client } = await start()
  const { sessionId } = await client.get('session/new', { _meta: meta })

  assert.ok(typeof sessionId === 'string')
  await client.get('session/prompt', message(sessionId, 'hello', meta))
  assert.deepEqual(saved(), [])
})

test('closing the chat, disconnecting the AI and leaving the account erase the point', async (t) => {
  const { first, id, meta, root, saved, sessionId } = await talked(t)

  await first.client.get('session/close', { sessionId })
  assert.deepEqual(saved(), [])
  const { sessionId: next } = await first.client.get('session/new', { _meta: meta })

  assert.ok(typeof next === 'string')
  await first.client.get('session/prompt', message(next, 'hello', meta))
  assert.equal(saved().length, 1)
  first.host.close()
  points().forget(root)
  assert.deepEqual(saved(), [])
  await first.host.signOut(id)
  assert.deepEqual(saved(), [])
})

const place = (folder: string) => ({
  folder,
  account: 'account',
  revision: 'revision',
  conversation: 'conversation',
  scope: '["team","chat"]',
})
const point = { history: [{ role: 'user', content: 'made-up' }], toolCalls: ['call-1'] }

test('a point lasts 24 hours from its turn, and reading it does not renew it', async (t) => {
  const { root, profile } = await desktop(t)
  let clock = Date.now()
  const store = points({ now: () => clock })
  const here = place(profile.folder)

  store.save(here, point)
  clock += 23 * hour
  assert.deepEqual(store.read(here), point)
  clock += hour
  assert.equal(store.read(here), undefined)
  store.save(here, point)
  const [name] = readdirSync(path.join(profile.folder, 'return-points'))
  const file = path.join(profile.folder, 'return-points', name)
  const old = new Date(clock - 25 * hour)
  const recent = new Date(clock - 23 * hour)

  utimesSync(file, recent, recent)
  store.sweep(root)
  assert.ok(existsSync(file))
  utimesSync(file, old, old)
  writeFileSync(`${file}.tmp`, 'unfinished')
  store.sweep(root)
  assert.deepEqual(readdirSync(path.dirname(file)), [])
})

test('nothing is kept without protected storage, with media, or past the size limit', async (t) => {
  const { profile } = await desktop(t)
  const here = place(profile.folder)
  const store = points()
  const refused = (history: unknown[], target = store) => {
    target.save(here, { history, toolCalls: [] })
    assert.equal(store.read(here), undefined)
  }

  refused(point.history, points({ cipher: () => null }))
  refused([{ role: 'user', content: [{ type: 'image', data: 'Zml4dHVyZQ==' }] }])
  refused([{ role: 'user', content: [{ type: 'input_file', file_data: 'Zml4dHVyZQ==' }] }])
  refused([{ role: 'user', content: 'data:image/png;base64,Zml4dHVyZQ==' }])
  refused([{ role: 'user', content: 'x'.repeat(4 * 1024 * 1024) }])
  store.save(here, { ...point, history: [{ role: 'system', content: 'rules' }, ...point.history] })
  assert.deepEqual(store.read(here), point)
})

test('a damaged point is erased, and one that cannot be erased stops the turn', async (t) => {
  const { profile } = await desktop(t)
  const here = place(profile.folder)
  const store = points()

  store.save(here, point)
  const dir = path.join(profile.folder, 'return-points')
  const file = path.join(dir, readdirSync(dir)[0])

  writeFileSync(file, 'damaged')
  assert.equal(store.read(here), undefined)
  assert.ok(!existsSync(file))
  mkdirSync(file)
  assert.throws(() => store.drop(here))
})

test('signing in as another account keeps only that account’s points', async (t) => {
  const { root, profile } = await desktop(t)
  const store = points()
  const here = place(profile.folder)
  const scope = path.basename(path.dirname(profile.folder))

  store.save(here, point)
  store.forget(root, scope)
  assert.deepEqual(store.read(here), point)
  store.forget(root, 'another-account')
  assert.equal(store.read(here), undefined)
})
