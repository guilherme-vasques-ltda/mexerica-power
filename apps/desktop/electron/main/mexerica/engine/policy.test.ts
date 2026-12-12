import assert from 'node:assert/strict'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { config, setup } from './test-host.ts'

const turn = { conversation: 'demo', prompt: 'test', text: () => assert.fail() }

for (const model of ['altered', 'substitute', 'redirect', 'provider']) {
  test(`the probe and the first turn reject different settings (${model})`, async (t) => {
    const { host, id } = setup(t)

    await host.connect(id, { ...config, model }, 'demo')
    await assert.rejects(host.probe(id), /complete/)
    await assert.rejects(host.turn(id, turn), /complete/)
  })
}

test('only the built-in project listing can be offered', async (t) => {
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
    for (const name of ['opencode.jsonc', 'opencode.json', '.pi/settings.json', '.mcp.json']) {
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
