import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { chooseVisibility, readModelVisibility, writeModelVisibility } from './model-visibility.ts'
import { returnPoints } from './return-point.ts'
import { config, setup } from './test-host.ts'
import { connect, message, metadata } from './test-transport.ts'

import type { TestContext } from 'node:test'

const { engineTransport } = await import('./transport.ts')

async function session(t: TestContext, multipleModels = false) {
  const engine = setup(t, { modelList: () => multipleModels })
  const transport = engineTransport(engine.host)
  const credentials = { NUPHOS_TOKEN: randomUUID(), MEXERICA_AI_TOKEN: randomUUID() }
  const meta = metadata(credentials)

  t.after(() => transport.close())
  assert.equal(transport.open('transport', 'external'), null)
  await assert.rejects(connect(transport, engine.id))
  await engine.host.connect(
    engine.id,
    { ...config, ...(multipleModels && { models: [config.model, 'alternate'] }) },
    randomUUID(),
  )
  const client = await connect(transport, engine.id)
  const control = await connect(transport, engine.id, 'control')
  const { sessionId } = await client.get('session/new', { _meta: meta })

  assert.ok(typeof sessionId === 'string')

  return { ...engine, transport, client, control, credentials, meta, sessionId }
}

test('the picker hides unchecked models while an existing selection keeps working', async (t) => {
  const { profile, sessionId, client, control, meta, host, id } = await session(t, true)
  const initial = readModelVisibility(profile.folder, [config.model, 'alternate'])
  const write = (visible: string[]) =>
    writeModelVisibility(profile.folder, chooseVisibility(initial, { visible, showNew: false }))
  const state = () => control.get('_openab/session/config_options', { sessionId })
  const select = (value: string) =>
    control.call('session/set_config_option', { sessionId, configId: 'model', value })

  write(['alternate'])
  assert.deepEqual((await state()).configOptions, [
    {
      id: 'model',
      name: 'Model',
      category: 'model',
      type: 'select',
      currentValue: config.model,
      options: [{ value: 'alternate', name: 'alternate' }],
    },
  ])
  assert.ok((await select(config.model)).error)
  assert.ok((await select('unlisted')).error)
  assert.ok((await select('alternate')).result)
  write([])
  assert.equal(
    ((await state()).configOptions as { currentValue: string }[])[0].currentValue,
    'alternate',
  )
  assert.deepEqual(await client.get('session/prompt', message(sessionId, 'continued', meta)), {
    stopReason: 'end_turn',
  })
  await assert.rejects(
    host.turn(id, { conversation: sessionId, model: 'unlisted', prompt: 'no', text: () => {} }),
  )
})

test('ACP binds each session to its runtime and bot, streams, resumes and forgets closed sessions', async (t) => {
  const { transport, id, sessionId, meta, client, control, credentials } = await session(t)
  const request = message(sessionId, 'hello', meta)

  assert.deepEqual(await client.get('session/prompt', request), { stopReason: 'end_turn' })
  assert.equal(client.updates[0]?.method, '_openab/session/prompt_accepted')
  assert.deepEqual(
    client.updates.flatMap(({ params }) => params.update?.content?.text ?? []),
    ['[]', 'hello'],
  )
  assert.deepEqual(
    client.updates.flatMap(({ params }) => params.update?.snapshot?.state ?? []),
    ['active', 'idle'],
  )
  assert.equal((await control.get('_openab/session/state', { sessionId })).state, 'idle')
  const again = await connect(transport, id)
  const resume = { sessionId, _meta: meta }

  assert.ok(
    (await again.call('session/resume', { sessionId, _meta: metadata(credentials, 'other') }))
      .error,
  )
  assert.deepEqual(await again.get('session/resume', resume), {
    _meta: { 'dev.openab/sessionAlive': true },
  })
  assert.ok((await client.call('session/prompt', request)).error)
  client.socket.close()
  await again.get('session/prompt', message(sessionId, 'continue', meta))
  assert.deepEqual(
    again.updates.flatMap(({ params }) => params.update?.content?.text ?? []),
    ['["hello"]', 'continue'],
  )
  await again.get('session/close', { sessionId })
  assert.deepEqual(await again.get('session/resume', resume), {
    _meta: { 'dev.openab/sessionAlive': false },
  })
})

test('only a control connection can refresh credentials, and cancellation releases the session', async (t) => {
  const { control, client, host, id, sessionId, credentials, meta } = await session(t)
  const next = { NUPHOS_TOKEN: randomUUID() }
  const refresh = { sessionId, expected: credentials, credentials: next }
  const pending = client.get('session/prompt', message(sessionId, 'stall', meta))

  assert.equal((await control.get('_openab/session/state', { sessionId })).state, 'active')
  assert.ok((await client.call('_openab/session/credentials', refresh)).error)
  await control.get('_openab/session/credentials', refresh)
  assert.ok((await control.call('_openab/session/credentials', refresh)).error)
  control.socket.send(
    JSON.stringify({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId } }),
  )
  assert.deepEqual(await pending, { stopReason: 'cancelled' })
  assert.ok((await control.call('_openab/session/credentials', refresh)).error)
  assert.equal((await host.probe(id)).tokens, 0)
  await client.get('session/prompt', message(sessionId, 'hello', metadata(next)))
  assert.equal((await host.probe(id)).tokens, 7)
})

test('refuse foreign sessions, non-text inputs, model overrides and unrestricted operations', async (t) => {
  const { control, client, host, id, sessionId, meta, credentials } = await session(t)
  const request = message(sessionId, 'test', meta)

  for (const bad of [
    metadata(credentials, 'other'),
    { ...meta, 'dev.openab/credentials': {} },
    { ...meta, 'dev.openab/workingDir': 'foreign' },
    { ...meta, 'ai.nuphos/runtimeDefaults': { model: 'other' } },
  ])
    assert.ok((await client.call('session/prompt', message(sessionId, 'test', bad))).error)
  assert.ok(
    (await client.call('session/prompt', { ...request, prompt: [{ type: 'image' }] })).error,
  )
  assert.ok((await client.call('session/resume', { sessionId: 'external', _meta: meta })).error)
  assert.ok((await control.call('session/prompt', request)).error)
  for (const method of [
    '_openab/runtime/login',
    '_openab/runtime/job',
    '_openab/runtime/terminal/start',
    'session/set_config_option',
  ])
    assert.ok((await control.call(method, { sessionId })).error)
  assert.equal((await host.probe(id)).tokens, 0)
  assert.deepEqual(client.updates, [])
  await host.connect(id, config, randomUUID())
  assert.ok((await client.call('session/prompt', request)).error)
})

test('two sessions share a connection without sharing history, cancellation or pending state', async (t) => {
  const { host, id, client, control, meta, sessionId } = await session(t)
  const other = { ...meta['ai.nuphos/session'].env, NUPHOS_SESSION_ID: 'second' }
  const second = { ...meta, 'ai.nuphos/session': { env: other } }
  const { sessionId: secondId } = await client.get('session/new', { _meta: second })

  assert.ok(typeof secondId === 'string')
  const first = client.get('session/prompt', message(sessionId, 'stall', meta))

  assert.ok((await client.call('session/prompt', message(sessionId, 'duplicate', meta))).error)
  await client.get('session/prompt', message(secondId, 'other', second))
  assert.equal((await control.get('_openab/session/state', { sessionId })).state, 'active')
  assert.equal((await control.get('_openab/session/state', { sessionId: secondId })).state, 'idle')
  await control.get('session/cancel', { sessionId })
  assert.deepEqual(await first, { stopReason: 'cancelled' })
  await client.get('session/prompt', message(sessionId, 'here', meta))
  await client.get('session/prompt', message(secondId, 'again', second))
  const texts = (chat: string) =>
    client.updates
      .filter(({ params }) => params.sessionId === chat)
      .flatMap(({ params }) => params.update?.content?.text ?? [])

  assert.deepEqual(texts(sessionId).slice(-2), ['[]', 'here'])
  assert.deepEqual(texts(secondId), ['[]', 'other', '["other"]', 'again'])
  const stalled = [
    client.call('session/prompt', message(sessionId, 'stall', meta)),
    client.call('session/prompt', message(secondId, 'stall', second)),
  ]

  await host.signOut(id)
  for (const answer of await Promise.all(stalled)) assert.ok(answer.error)
  assert.ok((await control.call('_openab/session/state', { sessionId })).error)
})

const bare = {
  'ai.nuphos/session': {
    env: { NUPHOS_SESSION_ID: 'bot', NUPHOS_TEAM_ID: 'team', MEXERICA_TOOLLESS_TURN: '1' },
    systemPrompt: 'Write drafts.',
  },
}

test('a session without actions answers one text, keeps nothing and stays apart from the chat', async (t) => {
  const { client, control, host, id, meta, sessionId, transport } = await session(t)
  const texts = (chat: string) =>
    client.updates
      .filter(({ params }) => params.sessionId === chat)
      .flatMap(({ params }) => params.update?.content?.text ?? [])

  await client.get('session/prompt', message(sessionId, 'secret plan', meta))
  const { sessionId: apart } = await client.get('session/new', { _meta: bare })

  assert.ok(typeof apart === 'string' && apart !== sessionId)
  assert.ok(await transport.nativeTestTarget(id, 'team', 'bot', config.model))
  assert.deepEqual(await client.get('session/prompt', message(apart, 'draft', bare)), {
    stopReason: 'end_turn',
  })
  assert.deepEqual(texts(apart), ['[]', 'draft'])
  for (const [chat, other] of [
    [apart, meta],
    [sessionId, bare],
  ] as const) {
    assert.ok((await client.call('session/prompt', message(chat, 'mixed', other))).error)
    assert.ok((await client.call('session/resume', { sessionId: chat, _meta: other })).error)
  }
  assert.ok((await client.call('session/resume', { sessionId: apart, _meta: bare })).error)
  const refresh = { sessionId: apart, expected: {}, credentials: {} }

  assert.ok((await control.call('_openab/session/credentials', refresh)).error)
  await client.get('session/close', { sessionId: apart })
  await client.get('session/prompt', message(sessionId, 'still here', meta))
  assert.deepEqual(texts(sessionId).slice(-2), ['["secret plan"]', 'still here'])
  assert.equal((await host.probe(id)).tokens, 21)
})

test('disconnect discards only the temporary sessions owned by that connection', async (t) => {
  const points = returnPoints({ build: '1.0.0', cipher: () => null })
  const discards = t.mock.method(points, 'discard')
  const { host, id } = setup(t, { returnPoints: points })
  const transport = engineTransport(host)
  const meta = metadata({ NUPHOS_TOKEN: randomUUID(), MEXERICA_AI_TOKEN: randomUUID() })

  t.after(() => transport.close())
  await host.connect(id, config, randomUUID())
  const client = await connect(transport, id)
  const other = await connect(transport, id)
  const control = await connect(transport, id, 'control')
  const { sessionId: main } = await client.get('session/new', { _meta: meta })

  assert.ok(typeof main === 'string')
  await client.get('session/prompt', message(main, 'before disconnect', meta))

  const turns = t.mock.method(host, 'turn')
  const { sessionId: active } = await client.get('session/new', { _meta: bare })
  const { sessionId: warming } = await client.get('session/new', { _meta: bare })
  const { sessionId: retained } = await other.get('session/new', { _meta: bare })

  assert.ok(typeof active === 'string')
  void client.call('session/prompt', message(active, 'stall', bare))
  const state = async (sessionId: unknown) =>
    (await control.get('_openab/session/state', { sessionId })).state

  assert.equal(await state(active), 'active')
  discards.mock.resetCalls()

  client.socket.close()
  client.socket.close()

  assert.equal(await state(active), 'dormant')
  assert.equal(await state(warming), 'dormant')
  assert.equal(await state(retained), 'idle')
  assert.deepEqual(
    discards.mock.calls.map(({ arguments: [{ conversation }] }) => conversation),
    [active, warming],
  )
  await assert.rejects(Promise.resolve(turns.mock.calls[0]!.result), { name: 'AbortError' })
  await assert.rejects(Promise.resolve(turns.mock.calls[1]!.result), { name: 'AbortError' })
  assert.deepEqual(await other.get('session/resume', { sessionId: main, _meta: meta }), {
    _meta: { 'dev.openab/sessionAlive': true },
  })
})

test('a session without actions opens its process early and contacts no AI until it has words', async (t) => {
  const { client, host, id, keys } = await session(t)
  const reads = t.mock.method(keys, 'get')
  const starts = t.mock.method(host, 'turn')
  const { sessionId: apart } = await client.get('session/new', { _meta: bare })

  assert.ok(typeof apart === 'string')
  assert.equal(starts.mock.callCount(), 1)
  await new Promise((resolve) => setTimeout(resolve, 600))
  assert.deepEqual(client.updates, [])
  assert.equal((await host.probe(id)).tokens, 0)
  const before = reads.mock.callCount()

  assert.deepEqual(await client.get('session/prompt', message(apart, 'draft', bare)), {
    stopReason: 'end_turn',
  })
  assert.equal(starts.mock.callCount(), 1)
  assert.equal(reads.mock.callCount(), before)
  // Closed before its words: the process goes away and nothing was asked.
  const { sessionId: dropped } = await client.get('session/new', { _meta: bare })

  await client.get('session/close', { sessionId: dropped })
  await assert.rejects(Promise.resolve(starts.mock.calls[1]!.result), { name: 'AbortError' })
  // Words for another model start over instead of going to the one prepared.
  const { sessionId: other } = await client.get('session/new', { _meta: bare })
  const changed = {
    ...bare,
    'ai.nuphos/session': { ...bare['ai.nuphos/session'], systemPrompt: 'Other.' },
  }

  await client.get('session/prompt', message(String(other), 'draft', changed))
  assert.equal(starts.mock.callCount(), 4)
  assert.equal((await host.probe(id)).tokens, 14)
})

test('the AI Mexerica pays for never writes in a session without actions', async (t) => {
  const { host, id } = setup(t, {
    managed: { resolve: async () => ({ ...config, key: async () => null }) },
  })
  const transport = engineTransport(host)

  t.after(() => transport.close())
  await host.connectManaged(id, config.model)
  const client = await connect(transport, id)
  const { sessionId } = await client.get('session/new', { _meta: bare })

  assert.ok(typeof sessionId === 'string')
  assert.ok((await client.call('session/prompt', message(sessionId, 'draft', bare))).error)
  assert.equal((await host.probe(id)).tokens, 0)
})

test('a new session of the same conversation starts without what the last one held', async (t) => {
  const { client, meta, sessionId } = await session(t)

  await client.get('session/prompt', message(sessionId, 'taken out by a rewind', meta))
  const { sessionId: next } = await client.get('session/new', { _meta: meta })

  assert.ok(typeof next === 'string' && next !== sessionId)
  await client.get('session/prompt', message(next, 'after', meta))
  assert.deepEqual(
    client.updates
      .filter(({ params }) => params.sessionId === next)
      .flatMap(({ params }) => params.update?.content?.text ?? []),
    ['[]', 'after'],
  )
})

test('managed authorization is required before admission and never survives transport close', async (t) => {
  const managed = {
    resolve: async () => ({ ...config, key: async () => null }),
  }
  const { host, id } = setup(t, { managed })
  const transport = engineTransport(host)
  const credentials = { NUPHOS_TOKEN: randomUUID(), MEXERICA_AI_TOKEN: randomUUID() }
  const meta = metadata(credentials)

  t.after(() => transport.close())
  await host.connectManaged(id, config.model)
  const client = await connect(transport, id)
  const control = await connect(transport, id, 'control')
  const { sessionId } = await client.get('session/new', { _meta: meta })

  assert.ok(typeof sessionId === 'string')
  for (const token of [undefined, '', 'not valid']) {
    const invalid = metadata({ ...credentials, MEXERICA_AI_TOKEN: token })

    assert.ok((await client.call('session/prompt', message(sessionId, 'hello', invalid))).error)
  }
  assert.deepEqual(client.updates, [])
  const first = client.get('session/prompt', message(sessionId, 'stall', meta))

  assert.ok(
    (
      await control.call('_openab/session/credentials', {
        sessionId,
        expected: credentials,
        credentials: { NUPHOS_TOKEN: randomUUID() },
      })
    ).error,
  )
  assert.deepEqual(await first, { stopReason: 'cancelled' })
  void client.call('session/prompt', message(sessionId, 'stall', meta))
  client.socket.close()
  assert.ok(
    (
      await control.call('_openab/session/credentials', {
        sessionId,
        expected: credentials,
        credentials,
      })
    ).error,
  )
  assert.equal((await host.probe(id)).tokens, 0)
})

test('a native decision uses no chat worker, action or saved history', async (t) => {
  const { client, host } = await session(t)
  const starts = t.mock.method(host, 'turn')
  const tagged = {
    'ai.nuphos/session': {
      ...bare['ai.nuphos/session'],
      env: {
        ...bare['ai.nuphos/session'].env,
        MEXERICA_REPLY_DECISION: 'unsupported',
      },
    },
  }
  const { sessionId } = await client.get('session/new', { _meta: tagged })

  assert.ok(typeof sessionId === 'string')
  assert.ok((await client.call('session/prompt', message(sessionId, '[]', bare))).error)
  assert.deepEqual(await client.get('session/prompt', message(sessionId, '[]', tagged)), {
    stopReason: 'end_turn',
  })
  assert.equal(starts.mock.callCount(), 0)
  assert.deepEqual(
    client.updates.flatMap(({ params }) => params.update?.content?.text ?? []),
    ['false'],
  )
  await client.get('session/close', { sessionId })
})
