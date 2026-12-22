import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { BotPack } from './client'

let offered = true
let stored: BotPack[] | null = []
let others: BotPack[] = []
const reads: string[] = []
const dom = new Window()

Object.defineProperty(dom.HTMLElement.prototype, 'animate', { value: undefined })
Object.defineProperty(dom, 'api', {
  value: {
    mexericaBotPacksRequest: async (method: string, path: string, body?: unknown) => {
      if (path.endsWith('/capabilities'))
        return offered
          ? { ok: true, body: { botPacks: { version: 1 } } }
          : { ok: false, status: 404 }
      if (method === 'PUT') {
        return { ok: true, body: { packs: stored, otherPacks: others } }
      }
      reads.push(path.split('/')[4] ?? '')

      return stored
        ? { ok: true, body: { packs: stored, otherPacks: others } }
        : { ok: false, status: 404 }
    },
  },
})
mock.module('posthog-js', () => ({ default: {} }))

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: (element: Element) => dom.getComputedStyle(element as never),
  requestAnimationFrame: (callback: FrameRequestCallback) => dom.requestAnimationFrame(callback),
  cancelAnimationFrame: (id: number) => dom.cancelAnimationFrame(id),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { BotPacksSection } = await import('./BotPacksSection')
const { matchesPack } = await import('./client')

const viewer = { id: 'viewer', name: 'Test', username: 'test', email: '' }
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))
const pack = (name: string, state: BotPack['state']): BotPack => ({
  id: `mcp:${name}`,
  kind: 'mcp',
  name,
  description: `${name} helps`,
  state,
})

async function render(owned = true) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () =>
    root.render(
      <CurrentUserContext value={viewer}>
        <BotPacksSection teamId="team" bot="bot" owned={owned} />
      </CurrentUserContext>,
    ),
  )
  await settle()

  return {
    container,
    unmount: async () => {
      await act(() => root.unmount())
      container.remove()
      queryClient.clear()
      reads.length = 0
      offered = true
      stored = []
      others = []
    },
  }
}

test('an older server shows nothing and asks nothing about the bot', async () => {
  offered = false
  const view = await render()

  try {
    assert.equal(view.container.innerHTML, '')
    assert.deepEqual(reads, [])
  } finally {
    await view.unmount()
  }
})

test("someone else's Bot and a 404 show nothing", async () => {
  const other = await render(false)

  assert.equal(other.container.innerHTML, '')
  await other.unmount()
  stored = null
  const gone = await render()

  try {
    assert.equal(gone.container.innerHTML, '')
  } finally {
    await gone.unmount()
  }
})

test('the owner sees the explanation, a search box and each pack with its state', async () => {
  stored = [pack('deploy', 'catalog'), pack('crm', 'off')]
  const view = await render()

  try {
    const text = view.container.textContent ?? ''

    assert.ok(text.includes('Connections and skills'))
    assert.ok(text.includes('This never gives the Bot new access.'))
    assert.ok(text.includes('deploy') && text.includes('crm'))
    assert.ok(text.includes('On request') && text.includes('Off'))
    assert.ok(view.container.querySelector('input'))
  } finally {
    await view.unmount()
  }
})

test('a skill names its kind and says that Off does not block its files', async () => {
  stored = [pack('deploy', 'always')]
  const without = await render()

  assert.ok(!without.container.textContent?.includes('do not block its files'))
  await without.unmount()
  stored = [pack('deploy', 'always')]
  others = [{ ...pack('notes', 'off'), id: 'skill:notes', kind: 'skill' }]
  const view = await render()

  try {
    const text = view.container.textContent ?? ''

    assert.ok(text.includes('Team skill') && text.includes('Connected server'))
    assert.ok(text.includes('do not block its files'))
  } finally {
    await view.unmount()
  }
})

test('with nothing to choose it says so, with no search box', async () => {
  const view = await render()

  try {
    assert.ok(view.container.textContent?.includes('Nothing to choose yet'))
    assert.equal(view.container.querySelector('input'), null)
  } finally {
    await view.unmount()
  }
})

test('search matches name or description', () => {
  assert.equal(matchesPack(pack('deploy', 'always'), 'DEP'), true)
  assert.equal(matchesPack(pack('deploy', 'always'), 'helps'), true)
  assert.equal(matchesPack(pack('deploy', 'always'), 'zzz'), false)
  assert.equal(matchesPack(pack('deploy', 'always'), '  '), true)
})
