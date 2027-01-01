import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { piConnections } from './pi-connections.ts'

import type { EngineSetup } from '../../../src/mexerica/engine/contract'
import type { AddressInfo } from 'node:net'
import type { TestContext } from 'node:test'

const signal = new AbortController().signal

/** A service of one format that lists its models only to its keys. */
async function service(t: TestContext, keys: string[], header: string, models: object[]) {
  const server = createServer((req, res) => {
    const key = String(req.headers[header] ?? '').replace(/^Bearer /u, '')
    const known = keys.includes(key)

    res.writeHead(known ? 200 : 401, { 'content-type': 'application/json' })
    res.end(JSON.stringify(known ? { data: models } : { error: { message: `no ${key}` } }))
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())

  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
}

function setup(t: TestContext) {
  const home = mkdtempSync(path.join(tmpdir(), 'pi-desktop-'))
  let restarts = 0

  t.after(() => rmSync(home, { recursive: true, force: true }))

  return {
    pi: piConnections(home, async () => {
      restarts++
    }),
    restarts: () => restarts,
    file: (name: string) => path.join(home, '.pi', 'agent', name),
    read(name: string) {
      return JSON.parse(readFileSync(path.join(home, '.pi', 'agent', name), 'utf8'))
    },
  }
}

const card = (
  baseUrl: string,
  apiKey: string,
  model: string,
  type: 'openai-chat' | 'anthropic-messages' = 'openai-chat',
): EngineSetup => ({
  card: 'other',
  label: 'Example',
  value: { baseUrl, type, models: [model], apiKey, name: 'Example' },
})

test('cards of different formats and two keys of one service each become a connection of Pi', async (t) => {
  const { pi, read, restarts } = setup(t)
  const openai = await service(t, ['key-one-0', 'key-two-0'], 'authorization', [
    { id: 'm1' },
    { id: 'm2' },
  ])
  const anthropic = await service(t, ['key-three'], 'x-api-key', [{ id: 'c1' }])
  const first = await pi.connect(card(openai, 'key-one-0', 'm2'), signal)
  const second = await pi.connect(card(openai, 'key-two-0', 'm1'), signal)
  const third = await pi.connect(card(anthropic, 'key-three', 'c1', 'anthropic-messages'), signal)
  const { providers } = read('models.json')
  const auth = read('auth.json')

  assert.deepEqual(
    [first, second, third].map((id) => auth[id].key),
    ['key-one-0', 'key-two-0', 'key-three'],
  )
  // The chosen model comes first, then the rest the service lists.
  assert.deepEqual(
    providers[first].models.map(({ id }: { id: string }) => id),
    ['m2', 'm1'],
  )
  assert.equal(providers[third].api, 'anthropic-messages')
  assert.equal(providers[third].baseUrl, anthropic.replace(/\/v1$/u, ''))
  assert.deepEqual(
    pi.list().map(({ name, models, ready }) => ({ name, models, ready })),
    [
      { name: 'Example', models: 2, ready: true },
      { name: 'Example 2', models: 2, ready: true },
      { name: 'Example 3', models: 1, ready: true },
    ],
  )
  assert.doesNotMatch(JSON.stringify(pi.list()), /key-(?:one|two|three)/u)
  assert.equal(restarts(), 3)
})

test('a refused key saves nothing, and a new key replaces only its own connection’s', async (t) => {
  const { pi, read, file } = setup(t)
  const url = await service(t, ['key-one-0', 'key-two-0', 'key-new-0'], 'authorization', [
    { id: 'm1' },
  ])

  await assert.rejects(
    pi.connect(card(url, 'key-wrong', 'm1'), signal),
    (error: Error) => !error.message.includes('key-wrong'),
  )
  assert.equal(existsSync(file('auth.json')), false)
  const first = await pi.connect(card(url, 'key-one-0', 'm1'), signal)
  const second = await pi.connect(card(url, 'key-two-0', 'm1'), signal)

  await assert.rejects(
    pi.replaceKey(first, 'key-wrong', signal),
    (error: Error) => !error.message.includes('key-wrong'),
  )
  await pi.replaceKey(first, 'key-new-0', signal)
  await pi.rename(first, 'Work')
  assert.equal(read('auth.json')[first].key, 'key-new-0')
  assert.equal(read('auth.json')[second].key, 'key-two-0')
  await pi.remove(first)
  assert.deepEqual(Object.keys(read('auth.json')), [second])
})

const source = (baseUrl: string, key: string, models = ['m1', 'm2']) => ({
  label: 'Acme',
  protocol: 'openai-chat' as const,
  baseUrl,
  key,
  models,
  available: [...models, 'hidden-used', 'hidden-unused'],
})

test('the built-in AI’s connection is copied once, with its name, address, key and models', async (t) => {
  const { pi, read, restarts } = setup(t)
  const url = await service(t, ['key-one-0', 'key-two-0'], 'authorization', [
    { id: 'm1' },
    { id: 'not-chosen' },
  ])

  assert.equal(await pi.copy(source(url, 'key-one-0'), ['hidden-used', 'gone'], signal), true)
  const [id] = Object.keys(read('auth.json'))
  const saved = read('models.json').providers[id]

  assert.equal(read('auth.json')[id].key, 'key-one-0')
  assert.equal(saved.name, 'Acme')
  assert.equal(saved.baseUrl, url)
  assert.deepEqual(
    saved.models.map((model: { id: string }) => model.id),
    ['m1', 'm2', 'hidden-used'],
  )
  assert.equal(await pi.copy(source(url, 'key-one-0'), ['hidden-used'], signal), false)
  assert.equal(restarts(), 1)
  // A model added since joins the same connection; another key is another one.
  assert.equal(await pi.copy(source(url, 'key-one-0', ['m1', 'm3']), [], signal), true)
  assert.deepEqual(
    pi.list().map(({ name, models }) => ({ name, models })),
    [{ name: 'Acme', models: 4 }],
  )
  await pi.copy(source(url, 'key-two-0'), [], signal)
  assert.deepEqual(
    pi.list().map(({ name }) => name),
    ['Acme', 'Acme 2'],
  )
  assert.equal(read('auth.json')[id].key, 'key-one-0')
})

test('a copy made without the service answering keeps the models it was given', async (t) => {
  const { pi } = setup(t)

  await pi.copy(source('http://127.0.0.1:9/v1', 'key-one-0', ['m1']), [], signal)
  assert.deepEqual(
    pi.list().map(({ models, ready }) => ({ models, ready })),
    [{ models: 1, ready: true }],
  )
})
