import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { BotPack, PacksView } from './client'

let missingRequestedSkill = false
let offered = true
let rejected = false
let onlyServers = false
let stored: BotPack[] | null = []
let others: BotPack[] = []
const reads: string[] = []
const dom = new Window()

Object.defineProperty(dom.HTMLElement.prototype, 'animate', { value: undefined })
Object.defineProperty(dom, 'api', {
  value: {
    mexericaBotPacksRequest: async (method: string, path: string, body?: unknown) => {
      if (rejected) return { ok: false, status: 500 }
      if (path.endsWith('/capabilities'))
        return offered
          ? { ok: true, body: { botPacks: { version: 1 } } }
          : { ok: false, status: 404 }
      if (method === 'PUT') {
        return { ok: true, body: { packs: stored, otherPacks: others } }
      }
      reads.push(path.split('/')[4] ?? '')

      return stored
        ? {
            ok: true,
            body: {
              packs: stored,
              missingRequestedSkill,
              otherPacks: onlyServers ? undefined : others,
            },
          }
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

async function render(owned = true, view: PacksView = 'all') {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () =>
    root.render(
      <CurrentUserContext value={viewer}>
        <BotPacksSection teamId="team" bot="bot" owned={owned} view={view} />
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
      missingRequestedSkill = false
      offered = true
      rejected = false
      onlyServers = false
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
    assert.ok(text.includes('This never gives the Agent new access.'))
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

test('the Skills tab shows only team skills with descriptions, counts and their actual states', async () => {
  stored = [pack('drive', 'always')]
  others = ['always', 'catalog', 'off'].map((state, i) => ({
    ...pack('skill-' + i, state as BotPack['state']),
    id: 'skill:' + i,
    kind: 'skill',
  }))
  const view = await render(true, 'skills')

  try {
    const text = view.container.textContent ?? ''

    for (const expected of [
      'Team skills',
      'skill-0 helps',
      'skill-1 helps',
      'skill-2 helps',
      'Always · 1',
      'On request · 1',
      'Off · 1',
    ])
      assert.ok(text.includes(expected), expected)
    assert.ok(!text.includes('drive'))
    assert.equal(view.container.querySelectorAll('[role="combobox"]').length, 3)
  } finally {
    await view.unmount()
  }
})

test('the Connections tab leaves team skills to the Skills tab', async () => {
  stored = [pack('crm', 'off')]
  others = [{ ...pack('notes', 'always'), kind: 'skill', id: 'skill:notes' }]
  const view = await render(true, 'connections')

  try {
    assert.ok(view.container.textContent.includes('crm'))
    assert.ok(!view.container.textContent.includes('notes'))
  } finally {
    await view.unmount()
  }
})

test('a missing offer or old server, an error and an empty team list are different', async () => {
  for (const state of ['not offered', 'legacy', 'failed', 'empty']) {
    offered = state !== 'not offered'
    onlyServers = state === 'legacy'
    rejected = state === 'failed'
    const view = await render(true, 'skills')

    try {
      const text = view.container.textContent
      const expected =
        state === 'empty'
          ? 'No team skills available for this Agent.'
          : state === 'failed'
            ? 'Could not load skills.'
            : 'Not available'

      assert.ok(text.includes(expected), state + text)
      if (!offered) assert.deepEqual(reads, [])
    } finally {
      await view.unmount()
    }
  }
})

test('an unavailable on-request skill can be refreshed without changing the choices', async () => {
  missingRequestedSkill = true
  const view = await render(true, 'skills')

  try {
    assert.match(view.container.textContent ?? '', /On request is unavailable/)
    const retry = view.container.querySelector('[role="status"] button')

    assert.ok(retry)
    missingRequestedSkill = false
    others = [
      {
        id: 'skill:reports',
        name: 'reports',
        description: 'Reports',
        kind: 'skill',
        state: 'catalog',
      },
    ]
    await act(async () => retry.click())
    await settle()
    assert.equal(reads.length, 2)
    assert.doesNotMatch(view.container.textContent ?? '', /On request is unavailable/)
    assert.match(view.container.textContent ?? '', /reports/)
  } finally {
    await view.unmount()
  }
})

test('the connections tab does not warn about missing skills', async () => {
  missingRequestedSkill = true
  const view = await render(true, 'connections')

  try {
    assert.doesNotMatch(view.container.textContent ?? '', /On request is unavailable/)
  } finally {
    await view.unmount()
  }
})
