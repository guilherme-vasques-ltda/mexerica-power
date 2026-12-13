import assert from 'node:assert/strict'
import { renameSync, rmSync, writeFileSync } from 'node:fs'
import { test } from 'node:test'

import { config, fixture, setup } from './test-host.ts'

for (const action of ['cancel', 'switch', 'close', 'sign-out']) {
  test(
    `${action} during streaming discards late text, history and usage`,
    { timeout: 15000 },
    async (t) => {
      const { host, id, file, store } = setup(t)
      const conversation = 'one'
      const chunks: string[] = []
      const text = (part: string) => chunks.push(part)

      await host.connect(id, config, 'demo')
      await host.turn(id, { conversation, prompt: 'first', text })
      assert.deepEqual(chunks.splice(0), ['[]', 'first'])
      assert.equal((await host.probe(id)).tokens, 7)

      const cancel = new AbortController()
      let change: Promise<void> | undefined
      const interrupted = host.turn(id, {
        conversation,
        prompt: 'interrupted',
        signal: cancel.signal,
        text(part) {
          text(part)
          if (chunks.length !== 1) return
          if (action === 'cancel') cancel.abort()
          if (action === 'close') host.close()
          if (action === 'switch') change = host.connect(id, config, 'replacement')
          if (action === 'sign-out') {
            rmSync(file)
            change = host.signOut(id)
          }
        },
      })

      await assert.rejects(interrupted, { name: 'AbortError' })
      await change
      assert.deepEqual(chunks.splice(0), ['["first"]'])
      if (action === 'sign-out') {
        assert.equal(store.size, 0)
        writeFileSync(file, fixture)
        await assert.rejects(host.probe(id), /Connect/)
        await host.connect(id, config, 'new')
      }
      const previous = action === 'cancel' ? 7 : 0

      assert.equal((await host.probe(id)).tokens, previous)
      await host.turn(id, { conversation, prompt: 'resume', text })
      assert.deepEqual(chunks, [previous ? '["first"]' : '[]', 'resume'])
      assert.equal((await host.probe(id)).tokens, previous + 7)
    },
  )
}

test('a late credential read cannot start a turn after sign-out', async (t) => {
  const { host, id, keys, store, profile } = setup(t)

  await host.connect(id, config, 'demo')
  const saved = store.get(profile.account)
  let release!: () => void

  keys.get = () =>
    new Promise((resolve) => {
      release = () => resolve(saved ?? null)
    })
  const chunks: string[] = []
  const pending = host.turn(id, {
    conversation: 'one',
    prompt: 'cancelled',
    text: (part) => chunks.push(part),
  })

  await host.signOut(id)
  release()
  await assert.rejects(pending, /Connect/)
  assert.deepEqual(chunks, [])
  assert.equal(store.size, 0)
})

test(
  'an idle worker releases the instance without saving its partial turn',
  { timeout: 10000 },
  async (t) => {
    const { host, id } = setup(t)
    const abort = new AbortController()
    const conversation = 'demo'
    const chunks: string[] = []

    await host.connect(id, config, 'demo')
    t.mock.timers.enable({ apis: ['setTimeout'] })
    await assert.rejects(
      host.turn(id, {
        conversation,
        prompt: 'stall',
        signal: abort.signal,
        text() {
          t.mock.timers.tick(300_001)
          setImmediate(() => abort.abort())
        },
      }),
      /complete/,
    )
    t.mock.timers.reset()
    assert.equal((await host.probe(id)).tokens, 0)
    await host.turn(id, { conversation, prompt: 'next', text: (part) => chunks.push(part) })
    assert.deepEqual(chunks, ['[]', 'next'])
  },
)

test('replacing the installed module during a turn prevents committing history and usage', async (t) => {
  const { host, id, file } = setup(t)
  const backup = file + '.old'
  const chunks: string[] = []
  const conversation = 'switch'

  await host.connect(id, config, 'demo')
  await assert.rejects(
    host.turn(id, {
      conversation,
      prompt: 'interrupted',
      text(part) {
        chunks.push(part)
        if (chunks.length !== 1) return
        renameSync(file, backup)
        writeFileSync(file, 'unverified')
      },
    }),
  )
  // The already verified worker can finish streaming. Its result must not persist.
  assert.deepEqual(chunks.splice(0), ['[]', 'interrupted'])
  await assert.rejects(host.probe(id), /verified/)
  rmSync(file)
  renameSync(backup, file)
  assert.equal((await host.probe(id)).tokens, 0)
  await host.turn(id, { conversation, prompt: 'new', text: (part) => chunks.push(part) })
  assert.deepEqual(chunks, ['[]', 'new'])
})
