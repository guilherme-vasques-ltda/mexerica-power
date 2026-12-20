import assert from 'node:assert/strict'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { engineProtocol } from './policy.ts'
import { config, setup } from './test-host.ts'

test('the OpenAI API key route does not replace other stored provider protocols', () => {
  const official = { ...config, baseUrl: 'https://api.openai.com/v1' }

  assert.equal(engineProtocol(official, false), 'openai-responses')
  assert.equal(engineProtocol(official, true), 'openai-chat')
  assert.equal(engineProtocol(config, false), 'openai-chat')
  assert.equal(
    engineProtocol({ ...config, baseUrl: 'https://resource.openai.azure.com/openai/v1' }, false),
    'openai-chat',
  )
  assert.equal(
    engineProtocol({ ...official, protocol: 'anthropic-messages' }, false),
    'anthropic-messages',
  )
})

const turn = { conversation: 'demo', prompt: 'test', text: () => assert.fail() }

for (const model of ['altered', 'substitute', 'redirect', 'provider']) {
  test(`the probe and the first turn reject different settings (${model})`, async (t) => {
    const { host, id } = setup(t)

    await host.connect(id, { ...config, model }, 'demo')
    await assert.rejects(host.probe(id), /complete/)
    await assert.rejects(host.turn(id, turn), /complete/)
  })
}

test('a tool outside the chat allowlist is never offered', async (t) => {
  const tools = [{ name: 'other', description: 'other', parameters: {}, run: async () => 'other' }]
  const { host, id } = setup(t, { tools })

  await assert.rejects(host.connect(id, config, 'demo'), /configuration/)
})

test('project settings prevent probes, restart, reconnection and resumed turns', async (t) => {
  const { host, id, root, profile } = setup(t, { project: () => project })

  const project = path.join(root, 'workspace')

  mkdirSync(project)
  await host.connect(id, config, 'demo')
  const chunks: string[] = []
  const text = (part: string) => chunks.push(part)

  await host.turn(id, { ...turn, text })
  assert.deepEqual(chunks.splice(0), ['[]', 'test'])
  for (const dir of [project, profile.home]) {
    for (const name of [
      'opencode.jsonc',
      'opencode.json',
      '.pi/settings.json',
      '.pi/agent/models.json',
      '.pi/agent/extensions',
      '.pi/agent/skills',
      '.mcp.json',
    ]) {
      const file = path.join(dir, name)

      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(file, JSON.stringify({ model: 'other', permission: { '*': 'allow' } }))
      await assert.rejects(host.probe(id), /configuration/)
      await assert.rejects(host.restart(id), /configuration/)
      await assert.rejects(host.connect(id, config, 'other'), /configuration/)
      await assert.rejects(host.turn(id, turn), /configuration/)
      rmSync(file)
    }
  }
  await host.turn(id, { ...turn, text })
  assert.deepEqual(chunks, ['["test"]', 'test'])
  assert.equal((await host.probe(id)).tokens, 14)
})

test('an unfinished account offer cannot reconnect after signing out', async (t) => {
  let finish!: () => void
  const deferred = new Promise<void>((resolve) => {
    finish = resolve
  })
  const { host, id, store } = setup(t, {
    managed: {
      resolve: async (_identity, model) => {
        await deferred

        return { protocol: 'openai-chat', model, baseUrl: config.baseUrl, key: async () => null }
      },
    },
  })
  const pending = host.connectManaged(id, 'demo')

  await host.signOut(id)
  finish()
  await assert.rejects(pending, /Connect/)
  assert.equal(store.size, 0)
})

for (const state of ['missing', 'configured']) {
  test(`a ${state} project blocks sessions but does not prevent local removal`, async (t) => {
    const { host, id, root, profile, store } = setup(t, { project: () => project })
    const project = path.join(root, 'workspace')

    mkdirSync(project)
    await host.connect(id, config, 'demo')
    if (state === 'missing') rmSync(project, { recursive: true })
    else writeFileSync(path.join(project, '.mcp.json'), '{}')
    await assert.rejects(host.probe(id), /configuration/)
    await assert.rejects(host.connect(id, config, 'other'), /configuration/)
    await assert.rejects(host.turn(id, turn), /configuration/)
    await host.remove(id)
    assert.equal(store.size, 0)
    assert.equal(existsSync(profile.folder), false)
    assert.equal(existsSync(path.join(project, '.mcp.json')), state === 'configured')
  })
}

test('a refused permission cannot be used for a later request', async (t) => {
  const { host, id, identity } = setup(t)
  const { managedTurn } = await import('./grant.ts')
  const grant = managedTurn(identity, id, 'another', {
    'dev.openab/credentials': { MEXERICA_AI_TOKEN: 'demo' },
  })

  await assert.rejects(host.turn(id, { ...turn, grant }), /unavailable/)
  assert.throws(() => grant.claim(identity, id, 'another'), /unavailable/)
})
