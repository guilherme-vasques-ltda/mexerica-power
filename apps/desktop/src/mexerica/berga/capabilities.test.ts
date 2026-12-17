import assert from 'node:assert/strict'
import { test } from 'node:test'

let answer: unknown = null

Object.assign(globalThis, {
  window: {
    api: { mexericaBerga: () => Promise.resolve({ ok: true, value: answer }) },
  },
})

const { bergaCapabilities } = await import('./client.ts')

test('BERGA gets a Bot’s Files, tools and rooms only where the server announces it', async () => {
  answer = { berga: 1, botSections: 1 }
  assert.equal((await bergaCapabilities('t')).botSections, true)
  answer = { berga: 1 }
  assert.equal((await bergaCapabilities('t')).botSections, false, 'an older server')
  answer = { berga: 0, botSections: 1 }
  assert.equal((await bergaCapabilities('t')).botSections, false, 'no BERGA, nothing to open')
  answer = { berga: 1, botSections: true }
  assert.equal((await bergaCapabilities('t')).botSections, false, 'only the announced 1')
})
