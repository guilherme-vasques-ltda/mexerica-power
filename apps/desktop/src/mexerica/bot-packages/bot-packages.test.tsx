import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { BotPackageCard } from './contract'
import type { ReactNode } from 'react'

type Call = { method: string; path: string; body?: unknown }

const card: BotPackageCard = {
  id: 'reviewer',
  version: '1.1.0',
  name: 'Reviewer',
  author: 'Mexerica',
  category: 'Writing',
  role: 'humanana',
  summary: 'Reviews texts',
  highlights: ['Checks names'],
  examples: ['Review this'],
  instructions: 'Review carefully.',
  skills: [{ key: 'review-text', description: 'How to review', needs: [] }],
  commands: [{ key: 'review', description: 'Reviews a text', needs: ['gmail'] }],
  memories: ['Prefer short sentences'],
  routines: ['Daily review'],
  requirements: [
    { provider: 'gmail', required: true, reason: 'Read drafts' },
    { provider: 'notion', required: false, reason: 'Read pages' },
  ],
}
const installedPackage = {
  packageId: 'reviewer',
  version: '1.0.0',
  revision: 1,
  requirements: [
    { ...card.requirements[0], state: 'missing' },
    { ...card.requirements[1], state: 'ready' },
  ],
  commands: card.commands,
  memories: [
    { id: 'a', text: 'First note' },
    { id: 'b', text: 'Second note' },
  ],
}
let offered = true
let installed: unknown[] = []
let conflict = false
const calls: Call[] = []
const updates: string[][] = []
const dom = new Window()

Object.defineProperty(dom.HTMLElement.prototype, 'animate', { value: undefined })
Object.defineProperty(dom, 'api', {
  value: {
    mexericaBotPackages: async () => [card],
    mexericaBotPackageUpdate: async (bot: string, id: string) => {
      updates.push([bot, id])

      return { ok: true, body: { status: 'updated', instructionsKept: true } }
    },
    mexericaBotPackagesRequest: async (method: string, path: string, body?: unknown) => {
      calls.push({ method, path, body })
      if (path.endsWith('/capabilities'))
        return offered
          ? { ok: true, body: { botPackages: { version: 1 } } }
          : { ok: false, status: 404 }
      if (path.endsWith('/installed')) return { ok: true, body: { bots: installed } }
      if (method === 'PUT' && conflict) return { ok: false, status: 409, code: 'package_changed' }
      if (path.includes('/bots/plain')) return { ok: false, status: 404 }

      return { ok: true, body: installedPackage }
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

const started: string[] = []

mock.module('../composio/use-catalog', () => ({
  useCatalogCapabilities: () => ({ connections: true }),
  useCatalogConnections: () => [{ toolkit: 'notion', status: 'active' }],
  useStartCatalogConnection: () => ({
    isPending: false,
    mutate: ({ toolkit }: { toolkit: string }) => started.push(toolkit),
  }),
}))
mock.module('../composio/contract', () => ({ catalogStartRoute: () => 'start' }))
mock.module('../../components/channels/BotImportRuntime', () => ({
  useBotRuntimeCard: () => ({ card: null, blocked: false }),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { BotPackageRows } = await import('./BotPackageRows')
const { BotPackageSection } = await import('./BotPackageSection')

const viewer = { id: 'viewer', name: 'Test', username: 'test', email: '' }
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)))
let unmount = async () => {}

async function render(node: ReactNode) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  unmount = async () => {
    await act(() => root.unmount())
    container.remove()
  }
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <CurrentUserContext value={viewer}>{node}</CurrentUserContext>
      </QueryClientProvider>,
    ),
  )
  await settle()

  return container
}
const page = () => dom.document.body.textContent ?? ''
const button = (label: string) =>
  [...dom.document.querySelectorAll('button')].find(
    (item) => item.textContent === label || item.getAttribute('aria-label') === label,
  )

async function press(label: string) {
  const target = button(label)

  assert.ok(target, label)
  await act(async () => target.click())
  await settle()
}

afterEach(async () => {
  await unmount()
  queryClient.clear()
  offered = true
  conflict = false
  installed = []
  for (const list of [calls, updates, started]) list.length = 0
})

test('an older server is offered no complete Bot and is asked nothing else', async () => {
  offered = false
  const view = await render(<BotPackageRows teamId="team" onOpen={() => {}} />)

  assert.equal(view.innerHTML, '')
  assert.equal(calls.length, 1)
})

test('the sheet shows everything the Bot brings and needs before it is added', async () => {
  await render(<BotPackageRows teamId="team" onOpen={() => {}} />)
  await act(async () => dom.document.querySelector('button')?.click())
  await settle()

  for (const text of [
    'Checks names',
    'How to review',
    '/review',
    'Prefer short sentences',
    'Daily review',
    'Review carefully.',
    'They arrive turned off.',
    'without any account or key',
    'Required',
    'Read drafts',
    'Not connected',
    'Recommended',
    'Connected',
  ])
    assert.ok(page().includes(text), text)
  assert.ok(button('Add Bot') && button('Download'))
  assert.deepEqual(started, [])
  await press('Connect Gmail')
  assert.deepEqual(started, ['gmail'])
  assert.equal(button('Connect Notion'), undefined)
})

test('a Bot already here can be updated in place, and another copy is still possible', async () => {
  installed = [{ botId: 'bot', packageId: 'reviewer', version: '1.0.0', name: 'My reviewer' }]
  await render(<BotPackageRows teamId="team" onOpen={() => {}} />)
  await act(async () => dom.document.querySelector('button')?.click())
  await settle()

  assert.ok(button('Add another'))
  await press('Update My reviewer')
  assert.deepEqual(updates, [['bot', 'reviewer']])
})

test('a Bot of someone else asks nothing, and one from no package shows nothing', async () => {
  const other = await render(<BotPackageSection teamId="team" bot="bot" owned={false} />)

  assert.equal(other.innerHTML, '')
  assert.ok(calls.every((call) => !call.path.includes('/bots/')))
  await unmount()
  const plain = await render(<BotPackageSection teamId="team" bot="plain" owned />)

  assert.equal(plain.innerHTML, '')
})

test('the owner deletes a starting note, and only that is sent', async () => {
  await render(<BotPackageSection teamId="team" bot="bot" owned />)
  assert.ok(page().includes('/review'))
  assert.equal(button('Save')?.hasAttribute('disabled'), true)
  await press('Remove note 1')
  await press('Save')
  assert.deepEqual(calls.find((call) => call.method === 'PUT')?.body, {
    revision: 1,
    memories: [{ id: 'b', text: 'Second note' }],
  })
})

test('notes changed elsewhere are read again instead of overwritten', async () => {
  conflict = true
  await render(<BotPackageSection teamId="team" bot="bot" owned />)
  const reads = () =>
    calls.filter((call) => call.method === 'GET' && call.path.endsWith('/bots/bot')).length
  const before = reads()

  await press('Remove note 1')
  await press('Save')
  assert.equal(reads(), before + 1)
})
