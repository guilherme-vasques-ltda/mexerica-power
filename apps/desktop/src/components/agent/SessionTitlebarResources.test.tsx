// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, beforeEach, jest, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

let stored: string
let reads: number
let shown: string[]

mock.module('../../api/agent-api', () => ({
  agentApi: {
    agentGetSessionResources: async () => {
      reads += 1

      return { resources: [{ id: stored }] }
    },
  },
}))
mock.module('../sidebar/SessionResources', () => ({
  SessionResources: ({ resources }: { resources: { id: string }[] }) => {
    shown = resources.map((resource) => resource.id)

    return null
  },
}))

const { SessionTitlebarResources } = await import('./SessionTitlebarResources')

let dom: Window
let visibility: 'visible' | 'hidden'
let unmount: () => Promise<void>
let restore: () => void
/** `visibilitychange` listeners on the document right now. */
let listeners: Set<unknown>

async function advance(ms: number) {
  for (let spent = 0; spent < ms; spent += 1000)
    await act(async () => void jest.advanceTimersByTime(1000))
}

async function setWindow(next: typeof visibility) {
  visibility = next
  await act(async () => void dom.document.dispatchEvent(new dom.Event('visibilitychange')))
}

beforeEach(async () => {
  stored = 'open'
  reads = 0
  shown = []
  visibility = 'visible'
  listeners = new Set()
  dom = new Window()
  Object.defineProperty(dom.document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  })
  const add = dom.document.addEventListener.bind(dom.document)
  const remove = dom.document.removeEventListener.bind(dom.document)

  dom.document.addEventListener = ((...args: Parameters<typeof add>) => {
    if (args[0] === 'visibilitychange') listeners.add(args[1])
    add(...args)
  }) as typeof add
  dom.document.removeEventListener = ((...args: Parameters<typeof remove>) => {
    if (args[0] === 'visibilitychange') listeners.delete(args[1])
    remove(...args)
  }) as typeof remove
  const values = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.keys(values).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  restore = () => {
    for (const [key, value] of original) {
      if (value) Object.defineProperty(globalThis, key, value)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
  jest.useFakeTimers()
  // `window.setInterval` runs on the fake clock too, as it is the global one in the app.
  dom.setInterval = globalThis.setInterval as unknown as typeof dom.setInterval
  dom.clearInterval = globalThis.clearInterval as unknown as typeof dom.clearInterval

  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  unmount = () => act(async () => root.unmount())
  await act(async () =>
    root.render(
      createElement(SessionTitlebarResources, {
        sessionId: 'session',
        teamId: 'team',
        onOpen: mock(),
        onOpenTab: mock(),
      }),
    ),
  )
  assert.equal(reads, 1)
  reads = 0
})

afterEach(async () => {
  await unmount()
  jest.useRealTimers()
  await dom.happyDOM.close()
  restore()
})

test('a visible window reads every 5 s', async () => {
  await advance(60_000)
  assert.equal(reads, 12)
})

test('a hidden window reads nothing, then once at once on return, then every 5 s', async () => {
  await setWindow('hidden')
  await advance(60_000)
  assert.equal(reads, 0)

  await setWindow('visible')
  assert.equal(reads, 1)
  await advance(10_000)
  assert.equal(reads, 3)
})

test('what the server rechecks after the read on return shows on the next tick', async () => {
  await setWindow('hidden')
  await advance(60_000)
  await setWindow('visible')
  assert.deepEqual(shown, ['open'])

  stored = 'merged'
  await advance(5_000)
  assert.deepEqual(shown, ['merged'])
})

test('a closed chat stops listening and reading', async () => {
  const before = listeners.size

  await setWindow('hidden')
  await unmount()
  unmount = () => Promise.resolve()
  assert.equal(before - listeners.size, 1)
  await setWindow('visible')
  await advance(10_000)
  assert.equal(reads, 0)
})
