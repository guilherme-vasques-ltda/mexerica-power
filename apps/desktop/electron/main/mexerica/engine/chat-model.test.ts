import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { config, setup } from './test-host.ts'
import { connect, message, metadata } from './test-transport.ts'

const { bindingChatVeto, CHAT_MODEL_INCOMPATIBLE, chatModelVeto } = await import('./chat-model.ts')
const { advertisedModels } = await import('./catalog-models.ts')
const { engineTransport } = await import('./transport.ts')
const { readModelVisibility, writeModelVisibility } = await import('./model-visibility.ts')

const specialist = 'grok-imagine-image-2.0'
const official = { ...config, baseUrl: 'https://api.grok.com/v1', model: specialist }

test('only an exact provider, channel and model with a published chat denial is vetoed', () => {
  const openai = chatModelVeto({ ...config, baseUrl: 'https://api.openai.com/v1' })

  for (const model of [
    'gpt-image-2.6-flare',
    'gpt-image-2.6-sunburst',
    'gpt-transcribe',
    'tts-1',
    'gpt-live-1.2',
  ])
    assert.equal(openai(model), true, model)
  assert.equal(openai('gpt-6-luna'), false)
  assert.equal(openai('gpt-image-2.6-flare-preview'), false)
  assert.equal(openai('openai/gpt-image-2.6-flare'), false)
  assert.equal(chatModelVeto(official)(specialist), true)
  assert.equal(chatModelVeto(official)('grok-4.20'), false)
  assert.equal(chatModelVeto(official)('grok-4.7'), false)

  for (const endpoint of [
    { ...config, baseUrl: 'https://openrouter.ai/api/v1' },
    { ...config, baseUrl: 'https://api.concentrate.ai/v1' },
    { ...config, baseUrl: 'https://api.grok.com/v1/proxy' },
    { ...config, baseUrl: 'https://api.grok.com.example.invalid/v1' },
    { ...official, protocol: 'anthropic-messages' as const },
  ]) {
    assert.equal(chatModelVeto(endpoint)(specialist), false)
    assert.equal(chatModelVeto(endpoint)('gpt-image-2.6-flare'), false)
  }
  assert.equal(
    chatModelVeto({
      ...config,
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    })('gemini-nano-banana-3'),
    false,
  )
})

test('the legacy list cannot reintroduce a blocked default, even without the list capability', async (t) => {
  const { profile, identity, host, id, keys } = setup(t)
  const { readBinding } = await import('./bindings.ts')

  await host.connect(id, { ...official, models: [specialist, 'grok-4.7'] }, 'fixture')
  const state = readModelVisibility(profile.folder, [specialist, 'grok-4.7'])

  assert.deepEqual(state.seen, [
    { id: specialist, visible: true },
    { id: 'grok-4.7', visible: true },
  ])
  assert.equal(state.kinds, undefined)
  writeModelVisibility(profile.folder, state)
  const saved = await readBinding(keys, profile.account)
  const options = { owner: identity.owner }

  assert.deepEqual(advertisedModels(profile.folder, saved, options), [])
  assert.deepEqual(advertisedModels(profile.folder, saved, { ...options, list: true }), [
    'grok-4.7',
  ])
  assert.equal(saved.model, specialist)
  assert.deepEqual(readModelVisibility(profile.folder, []), state)
})

test('managed routes do not inherit direct provider denials or resolve the vault', () => {
  const sources = { vault: () => assert.fail('unexpected vault resolution') }

  assert.equal(
    bindingChatVeto({ kind: 'managed', model: specialist }, sources, 'owner')(specialist),
    false,
  )
  assert.equal(
    bindingChatVeto(
      { kind: 'vault', managed: true, model: specialist },
      sources,
      'owner',
    )(specialist),
    false,
  )
})

test('a borrowed key is not read to omit or refuse a specialist from its original connection', async (t) => {
  const source = {
    kind: 'card' as const,
    sourceInstanceId: 'saved',
    model: specialist,
    ref: 'revision',
  }
  const key = t.mock.fn(async () => assert.fail('unexpected key read'))
  const cards = { bind: () => source, resolve: () => ({ ...official, key }) }
  const { host, id } = setup(t, { cards })

  await host.connectCard(id, source.sourceInstanceId, specialist)
  assert.deepEqual((await host.runtime(id)).readModels(), { available: [specialist], visible: [] })
  await assert.rejects(
    host.turn(id, { conversation: 'saved', prompt: 'blocked', text: () => assert.fail() }),
    { message: CHAT_MODEL_INCOMPATIBLE },
  )
  assert.equal(key.mock.callCount(), 0)
})

test('an old saved choice is refused before a prompt is accepted, and chat history is unchanged', async (t) => {
  const { host, id, profile, store } = setup(t, { modelList: () => true })
  const request = t.mock.method(globalThis, 'fetch', async () => assert.fail('unexpected request'))
  const transport = engineTransport(host)
  const meta = metadata({ NUPHOS_TOKEN: 'fixture' })
  const defaults = (model: string) => ({ ...meta, 'ai.nuphos/runtimeDefaults': { model } })

  t.after(() => transport.close())
  await host.connect(id, { ...official, models: [specialist, 'grok-4.7'] }, 'fixture')
  writeModelVisibility(
    profile.folder,
    readModelVisibility(profile.folder, [specialist, 'grok-4.7']),
  )
  const file = join(profile.folder, 'model-visibility.json')
  const before = readFileSync(file)
  const binding = store.get(profile.account)
  const client = await connect(transport, id)

  assert.deepEqual(
    (
      await client.call('session/set_config_option', {
        sessionId: 'not-loaded',
        configId: 'model',
        value: specialist,
      })
    ).error,
    { code: -32003, message: CHAT_MODEL_INCOMPATIBLE },
  )
  const { sessionId } = await client.get('session/new', { _meta: defaults(specialist) })

  assert.equal(typeof sessionId, 'string')
  const options = () => client.get('_openab/session/config_options', { sessionId })

  assert.deepEqual((await options()).configOptions, [
    {
      id: 'model',
      name: 'Model',
      category: 'model',
      type: 'select',
      currentValue: specialist,
      options: [{ value: 'grok-4.7', name: 'grok-4.7' }],
    },
  ])
  assert.deepEqual(
    (
      await client.call('session/set_config_option', {
        sessionId,
        configId: 'model',
        value: specialist,
      })
    ).error,
    { code: -32003, message: CHAT_MODEL_INCOMPATIBLE },
  )
  assert.deepEqual(
    (await client.call('session/prompt', message(sessionId as string, 'refused', meta))).error,
    { code: -32003, message: CHAT_MODEL_INCOMPATIBLE },
  )
  assert.deepEqual(client.updates, [])

  const text = t.mock.fn()
  const turn = { conversation: sessionId as string, prompt: 'direct', text }

  await assert.rejects(host.turn(id, turn), { message: CHAT_MODEL_INCOMPATIBLE })
  assert.equal(text.mock.callCount(), 0)
  assert.equal((await host.probe(id)).tokens, 0)

  const allowed = { ...turn, model: 'grok-4.7' }

  await host.turn(id, { ...allowed, prompt: 'first' })
  await assert.rejects(host.turn(id, { ...turn, model: specialist }), {
    message: CHAT_MODEL_INCOMPATIBLE,
  })
  await host.turn(id, { ...allowed, prompt: 'second' })
  assert.deepEqual(
    text.mock.calls.map(({ arguments: [part] }) => part),
    ['[]', 'first', '["first"]', 'second'],
  )
  assert.equal(request.mock.callCount(), 0)
  assert.deepEqual(readFileSync(file), before)
  assert.equal(store.get(profile.account), binding)
  assert.match(JSON.stringify(await options()), /"currentValue":"grok-imagine-image-2.0"/u)
})

test('the rollback key restores the old menu and send behavior without changing preferences', async (t) => {
  const previous = process.env.MEXERICA_ENGINE_CHAT_MODEL_GUARD

  t.after(() => {
    if (previous === undefined) delete process.env.MEXERICA_ENGINE_CHAT_MODEL_GUARD
    else process.env.MEXERICA_ENGINE_CHAT_MODEL_GUARD = previous
  })
  process.env.MEXERICA_ENGINE_CHAT_MODEL_GUARD = '0'
  const { host, id } = setup(t)

  await host.connect(id, official, 'fixture')
  const runtime = await host.runtime(id)
  const chunks: string[] = []

  assert.deepEqual(runtime.readModels(), { available: [specialist], visible: [specialist] })
  await host.turn(id, { conversation: 'old', prompt: 'fixture', text: (part) => chunks.push(part) })
  assert.deepEqual(chunks, ['[]', 'fixture'])
})
