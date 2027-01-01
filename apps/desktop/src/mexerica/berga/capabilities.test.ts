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

test('the history opens only where the server announces it', async () => {
  answer = { berga: 1, history: 1 }
  assert.equal((await bergaCapabilities('t')).history, true)
  answer = { berga: 1 }
  assert.equal((await bergaCapabilities('t')).history, false, 'an older server')
  answer = { berga: 0, history: 1 }
  assert.equal((await bergaCapabilities('t')).history, false, 'no BERGA, no history')
})

test('the Director window opens only where the server announces it', async () => {
  answer = { berga: 1, director: 1, directorLessons: 1 }
  let caps = await bergaCapabilities('t')

  assert.equal(caps.director, true)
  assert.equal(caps.directorLessons, true)
  answer = { berga: 1 }
  caps = await bergaCapabilities('t')
  assert.equal(caps.director, false, 'an older server')
  assert.equal(caps.directorLessons, false)
  answer = { berga: 0, director: 1, directorLessons: 1 }
  caps = await bergaCapabilities('t')
  assert.equal(caps.director, false, 'no BERGA, no Director')
  assert.equal(caps.directorLessons, false)
  answer = { berga: 1, directorLessons: 1 }
  assert.equal((await bergaCapabilities('t')).directorLessons, false, 'lessons need the Director')
  answer = { berga: 1, director: true }
  assert.equal((await bergaCapabilities('t')).director, false, 'only the announced 1')
})

test('private corrections require a server that announces them for Berga', async () => {
  answer = { berga: 1, corrections: 1 }
  let caps = await bergaCapabilities('t')

  assert.equal(caps.corrections, true)
  assert.equal(caps.requiredReviewer, false)
  answer = { berga: 1, requiredReviewer: 1 }
  caps = await bergaCapabilities('t')
  assert.equal(caps.corrections, false)
  assert.equal(caps.requiredReviewer, true)
  answer = { berga: 0, corrections: 1 }
  assert.equal((await bergaCapabilities('t')).corrections, false)
})
