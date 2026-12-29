import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { OIncognitoPreview } from './client'
import type { ReactNode } from 'react'

const PLAN = {
  name: 'OIncognito',
  reserved: true as const,
  instructions: 'Keep what the owner says to yourself.',
  permissions: 'auto-mode' as const,
}

let offered = true
let reserved: boolean | null = false
let preview: OIncognitoPreview = { plan: PLAN, exists: false, sessionId: null }
let archived: { sessionId: string; title: string; archivedAt: string }[] = []
let failure: Error | null = null
const calls: string[] = []
const opened: string[] = []

const dom = new Window()

Object.defineProperty(dom.HTMLElement.prototype, 'animate', { value: undefined })
Object.defineProperty(dom, 'api', {
  value: {
    mexericaReservedOffer: async () => {
      calls.push('offer')

      return offered
    },
    mexericaReservedRead: async () => {
      calls.push('read')

      return reserved
    },
    mexericaReservedSet: async (_team: string, _bot: string, release: boolean) => {
      calls.push(release ? 'release' : 'reserve')
      if (failure) throw failure
      reserved = !release

      return { reserved }
    },
    mexericaReservedArchived: async () => archived,
    mexericaOincognitoPreview: async () => preview,
    mexericaOincognitoCreate: async () => {
      calls.push('create')

      return { sessionId: 'c'.repeat(24), created: true }
    },
  },
})
mock.module('posthog-js', () => ({ default: {} }))
mock.module('../../components/Modal', () => ({
  Modal: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? children : null),
}))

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
const { ReservedSection } = await import('./ReservedSection')
const { ReservedArchived } = await import('./ReservedArchived')
const { OIncognitoRow } = await import('./OIncognitoRow')

const viewer = { id: 'viewer', name: 'Test', username: 'test', email: '' }
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))

async function render(node: ReactNode) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => root.render(<CurrentUserContext value={viewer}>{node}</CurrentUserContext>))
  await settle()

  return {
    container,
    click: async (label: string) => {
      const button = [...dom.document.querySelectorAll('button, [role="switch"]')].find(
        (item) => item.textContent?.includes(label) || item.getAttribute('aria-label') === label,
      )

      assert.ok(button, `no control named ${label}`)
      await act(async () => (button as unknown as HTMLElement).click())
      await settle()
    },
    unmount: async () => {
      await act(() => root.unmount())
      container.remove()
      queryClient.clear()
      calls.length = 0
      opened.length = 0
      failure = null
      offered = true
      reserved = false
      archived = []
      preview = { plan: PLAN, exists: false, sessionId: null }
    },
  }
}

test('a server that does not announce reserved Bots shows nothing and reads nothing of the Bot', async () => {
  offered = false
  const view = await render(<ReservedSection teamId="team" bot="bot" owned />)

  try {
    assert.equal(view.container.innerHTML, '')
    assert.ok(!calls.includes('read'))
  } finally {
    await view.unmount()
  }
})

test("someone else's Bot shows nothing and asks nothing", async () => {
  const view = await render(<ReservedSection teamId="team" bot="bot" owned={false} />)

  try {
    assert.equal(view.container.innerHTML, '')
    assert.deepEqual(calls, [])
  } finally {
    await view.unmount()
  }
})

test('a 404 on this Bot (answered null) shows nothing', async () => {
  reserved = null
  const view = await render(<ReservedSection teamId="team" bot="bot" owned />)

  try {
    assert.equal(view.container.innerHTML, '')
  } finally {
    await view.unmount()
  }
})

test('an existing Bot gets an explanation and no switch, and nothing is sent', async () => {
  const view = await render(<ReservedSection teamId="team" bot="bot" owned />)

  try {
    const text = view.container.textContent ?? ''

    assert.match(text, /cannot be made reserved|não pode ser reservado/iu)
    assert.match(text, /not a lock on the computer|Não é uma tranca no computador/u)
    assert.equal(view.container.querySelector('[role="switch"]'), null)
    assert.deepEqual(
      calls.filter((call) => call === 'reserve' || call === 'release'),
      [],
    )
  } finally {
    await view.unmount()
  }
})

test('a reserved Bot says what stays and what does not', async () => {
  reserved = true
  const view = await render(<ReservedSection teamId="team" bot="bot" owned />)

  try {
    const text = view.container.textContent ?? ''

    assert.match(text, /Reserved from other Agents|Reservado para os outros Agentes/u)
    assert.match(text, /not a lock on the computer|Não é uma tranca no computador/u)
    assert.match(text, /asks you first|pergunta a você antes/u)
  } finally {
    await view.unmount()
  }
})

test('releasing asks first, sends nothing when cancelled, and releases only after the confirmation', async () => {
  reserved = true
  const view = await render(<ReservedSection teamId="team" bot="bot" owned />)

  try {
    await view.click('Reserved from other Agents')
    assert.ok(!calls.includes('release'))
    assert.match(dom.document.body.textContent ?? '', /Nothing is deleted|Nada é apagado/u)
    await view.click('Cancel')
    assert.ok(!calls.includes('release'))
    await view.click('Reserved from other Agents')
    await view.click('Release')
    assert.deepEqual(
      calls.filter((call) => call === 'release'),
      ['release'],
    )
  } finally {
    await view.unmount()
  }
})

test('reserved Bots in the archive are listed by name only when there are some', async () => {
  const empty = await render(<ReservedArchived teamId="team" />)

  try {
    assert.equal(empty.container.innerHTML, '')
  } finally {
    await empty.unmount()
  }
  archived = [{ sessionId: 'd'.repeat(24), title: 'Diary', archivedAt: '2026-12-01T10:00:00.000Z' }]
  const view = await render(<ReservedArchived teamId="team" />)

  try {
    assert.match(view.container.textContent ?? '', /Diary/u)
  } finally {
    await view.unmount()
  }
})

test('OIncognito creates nothing until confirmed, and asking again opens the same Bot', async () => {
  const view = await render(<OIncognitoRow teamId="team" onOpen={(id) => opened.push(id)} />)

  try {
    assert.match(view.container.textContent ?? '', /OIncognito/u)
    await view.click('OIncognito')
    assert.ok(!calls.includes('create'))
    assert.match(dom.document.body.textContent ?? '', /Keep what the owner says/u)
    await view.click('Create OIncognito')
    assert.deepEqual(opened, ['c'.repeat(24)])
    assert.deepEqual(
      calls.filter((call) => call === 'create'),
      ['create'],
    )
  } finally {
    await view.unmount()
  }
})

test('without reserved Bots on the server, the template row is not there', async () => {
  offered = false
  const view = await render(<OIncognitoRow teamId="team" onOpen={(id) => opened.push(id)} />)

  try {
    assert.equal(view.container.innerHTML, '')
  } finally {
    await view.unmount()
  }
})
