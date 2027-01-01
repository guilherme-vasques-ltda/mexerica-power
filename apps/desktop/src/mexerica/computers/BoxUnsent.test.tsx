import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { UnsentWork } from '../../api/device-types'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, { configurable: true, value: Reflect.get(dom, key) })
Object.defineProperty(globalThis, 'window', { configurable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true })
let answer: () => Promise<{ unsent: UnsentWork }>

mock.module('../../api', () => ({ api: { boxUnsent: () => answer() } }))

const { createRoot } = await import('react-dom/client')
const { BoxUnsent } = await import('./BoxUnsent')
let computer = 0

async function read(reply: typeof answer) {
  answer = reply
  const host = document.createElement('div')
  const root = createRoot(host)

  await act(async () => {
    root.render(<BoxUnsent deviceId={`box-${String(computer++)}`} teamId="team" />)
  })
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))
  const text = host.textContent ?? ''

  await act(() => root.unmount())

  return text
}

const changed = (files: number, commits: number, noRemote = false) =>
  read(async () => ({ unsent: { state: 'changed', files, commits, noRemote } }))

test('says how much exists only on that computer', async () => {
  assert.match(
    await changed(3, 1),
    /Only on this computer, not sent to GitHub: 3 files and 1 unsent commit\./u,
  )
  const local = await changed(0, 0, true)

  assert.match(local, /A project in it has no copy on GitHub\./u)
  assert.doesNotMatch(local, /Only on this computer/u)
})

test('calls it sent only when every project was read, and says what was not looked at', async () => {
  const text = await read(async () => ({ unsent: { state: 'clean' } }))

  assert.match(text, /Every project in it was sent to GitHub\./u)
  assert.match(text, /Files outside a project were not checked\./u)
})

test('a computer asleep and an older server are not "nothing to lose"', async () => {
  for (const reply of [
    async () => ({ unsent: { state: 'unknown' as const } }),
    () => Promise.reject(new Error('not_found')),
  ]) {
    const text = await read(reply)

    assert.match(text, /Could not check this computer/u)
    assert.doesNotMatch(text, /was sent to GitHub\.$/u)
  }
})

test('waits for the answer in words', async () => {
  assert.match(await read(() => new Promise(() => {})), /Checking for work/u)
})
