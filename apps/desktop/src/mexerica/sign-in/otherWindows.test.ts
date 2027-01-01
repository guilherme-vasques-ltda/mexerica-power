import assert from 'node:assert/strict'
import { test } from 'node:test'

const page = new EventTarget() as EventTarget & { location: { reload: () => void } }
const values = new Map<string, string>()
let reloads = 0

page.location = { reload: () => reloads++ }
Object.assign(globalThis, {
  window: page,
  localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  },
})

const { announceSignIn, followSignIn } = await import('./otherWindows.ts')

/** What the browser tells every window but the one that wrote. */
const stored = (key: string, newValue: string | null) =>
  page.dispatchEvent(Object.assign(new Event('storage'), { key, newValue }))

test('a window that asks for the sign-in reloads once another one has it', () => {
  const stop = followSignIn()

  announceSignIn()
  assert.equal(reloads, 0, 'the window that signed in goes on by itself')
  const [[key, value]] = values

  stored('something else', 'x')
  stored(key, null)
  assert.equal(reloads, 0)
  stored(key, value)
  assert.equal(reloads, 1)
  stop()
  stored(key, value)
  assert.equal(reloads, 1)
})
