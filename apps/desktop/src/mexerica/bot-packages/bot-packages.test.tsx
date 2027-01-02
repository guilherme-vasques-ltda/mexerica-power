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
  routines: [
    { key: 'rascunhos-do-dia', name: 'Rascunhos do dia' },
    { key: 'voz-em-dia', name: 'Voz em dia' },
  ],
  requirements: [
    { provider: 'gmail', required: true, reason: 'Read drafts' },
    { provider: 'notion', required: false, reason: 'Read pages' },
  ],
}
const installedPackage = {
  packageId: 'reviewer',
  skills: card.skills,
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
let routineReviewOffered = false
let routineConnectionsOffered = false
let catalogCard = card
let installed: unknown[] = []
let conflict = false
let offline = false
let elsewhere: (typeof installedPackage & { routineChecks?: unknown[] }) | null = null
const calls: Call[] = []
const updates: string[][] = []
const opened: string[][] = []
const openedEditors: string[][] = []
const snapshots = new Map<string, unknown>()
const dom = new Window()
const imports: unknown[] = []

Object.defineProperty(dom.HTMLElement.prototype, 'animate', { value: undefined })
Object.defineProperty(dom, 'api', {
  value: {
    mexericaBotPackages: async () => [catalogCard],
    agentListBotTemplates: async () => [{ ...card, avatar: 'humanana', integrations: [] }],
    agentChooseBotImport: async (_target: unknown, _id: string, selected: BotPackageCard) => {
      imports.push(selected.id)

      return { id: 'preview', items: [], manifest: { bots: [{ key: selected.id }] } }
    },
    agentApplyBotImport: async (_target: unknown, _id: string, options: unknown) => {
      imports.push(options)

      return {
        items: [{ kind: 'bot', state: 'applied', sessionId: 'agent', privateChatId: 'private' }],
      }
    },
    agentSetSuggestedBotFace: async () => {},
    mexericaBotPackageUpdate: async (bot: string, id: string) => {
      updates.push([bot, id])

      return { ok: true, body: { status: 'updated', instructionsKept: true } }
    },
    mexericaBotPackagesRequest: async (method: string, path: string, body?: unknown) => {
      calls.push({ method, path, body })
      if (path.endsWith('/capabilities'))
        return offered
          ? {
              ok: true,
              body: {
                botPackages: {
                  version: 1,
                  routineReview: routineReviewOffered,
                  routineConnections: routineConnectionsOffered,
                },
              },
            }
          : { ok: false, status: 404 }
      if (path.endsWith('/installed')) return { ok: true, body: { bots: installed } }
      if (method === 'PUT' && conflict) return { ok: false, status: 409, code: 'package_changed' }
      if (path.includes('/bots/plain')) return { ok: false, status: 404 }
      if (offline) return { ok: false, status: 503 }

      return { ok: true, body: snapshots.get(path) ?? elsewhere ?? installedPackage }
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

const catalog = { ...(await import('../composio/use-catalog')) }

mock.module('../composio/use-catalog', () => ({
  ...catalog,
  useCatalogCapabilities: () => ({ connections: true }),
  useCatalogConnections: () => [{ toolkit: 'notion', status: 'active' }],
  useStartCatalogConnection: () => ({
    isPending: false,
    mutate: ({ toolkit }: { toolkit: string }) => started.push(toolkit),
  }),
}))
const contract = { ...(await import('../composio/contract')) }

mock.module('../composio/contract', () => ({ ...contract, catalogStartRoute: () => 'start' }))
mock.module('../../components/channels/BotImportRuntime', () => ({
  useBotRuntimeCard: () => ({ card: null, blocked: false }),
}))
mock.module('../bot-settings/openBotEditor', () => ({
  openBotEditor: (bot: string, tab: string) => openedEditors.push([bot, tab]),
}))
mock.module('../trigger-editor/TriggerEditModal', () => ({
  TriggerEditModal: ({ teamId, triggerId }: { teamId: string; triggerId: string }) => {
    opened.push([teamId, triggerId])

    return null
  },
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { BotPackageRows } = await import('./BotPackageRows')
const { BotPackageSection } = await import('./BotPackageSection')
const { refreshPackages, useBotPackages, usePackageCommands } = await import('./use-bot-packages')
const { noteTopicOf, resetBotTopicNotes } = await import('../bot-topics/topicOf')

const Rows = ({ onNavigate }: { onNavigate?: () => void }) => (
  <BotPackageRows
    packages={useBotPackages()}
    teamId="team"
    onOpen={() => {}}
    onNavigate={onNavigate}
  />
)
const Commands = ({ session }: { session: string }) => (
  <p>
    {usePackageCommands('team', session)
      .map((item) => item.key)
      .join()}
  </p>
)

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
  routineReviewOffered = false
  routineConnectionsOffered = false
  catalogCard = card
  conflict = false
  offline = false
  elsewhere = null
  resetBotTopicNotes()
  installed = []
  snapshots.clear()
  for (const list of [calls, updates, started, opened, openedEditors, imports]) list.length = 0
})

test('an older server is offered no complete Bot and is asked nothing else', async () => {
  offered = false
  const view = await render(<Rows />)

  assert.equal(view.innerHTML, '')
  assert.equal(calls.length, 1)
})

test('a scoped package is hidden from a server that cannot enforce its routine connections', async () => {
  catalogCard = { ...card, routines: [{ key: 'scope', name: 'Private summary', connections: [] }] }
  const view = await render(<Rows />)

  assert.equal(view.innerHTML, '')
})

test('routine connections are visible on the package sheet before adding the Agent', async () => {
  routineConnectionsOffered = true
  catalogCard = {
    ...card,
    routines: [
      { key: 'none', name: 'Public summary', connections: [] },
      { key: 'mail', name: 'Inbox summary', connections: ['gmail'] },
    ],
  }
  await render(<Rows />)
  await act(async () => dom.document.querySelector('button')?.click())
  await settle()

  const scope = [...dom.document.querySelectorAll('details[open]')].find((part) =>
    part.textContent?.includes('Public summary'),
  )

  assert.ok(scope?.textContent?.includes('When you turn it on, it uses no connections.'))
  assert.ok(scope?.textContent?.includes('When you turn it on, it can use: Gmail.'))
  assert.ok(
    scope?.textContent?.includes(
      'These routines run only with Claude Code on a compatible server.',
    ),
  )
})

test('the sheet shows everything the Bot brings and needs before it is added', async () => {
  await render(<Rows />)
  await act(async () => dom.document.querySelector('button')?.click())
  await settle()

  for (const text of [
    'Checks names',
    'How to review',
    '/review',
    'Prefer short sentences',
    'Drafts of the day',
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
  assert.ok(button('Add Agent') && button('Download'))
  assert.deepEqual(started, [])
  await press('Connect Gmail')
  assert.deepEqual(started, ['gmail'])
  assert.equal(button('Connect Notion'), undefined)
})

test('a Bot already here can be updated in place, and another copy is still possible', async () => {
  installed = [{ botId: 'bot', packageId: 'reviewer', version: '1.0.0', name: 'My reviewer' }]
  await render(<Rows />)
  await act(async () => dom.document.querySelector('button')?.click())
  await settle()

  assert.ok(button('Add another'))
  await press('Update My reviewer')
  assert.deepEqual(updates, [['bot', 'reviewer']])
})

test('the Humanana package compares routine states and Gmail access across its installed Agents', async () => {
  routineReviewOffered = true
  catalogCard = { ...card, id: 'humanana', name: 'Humanana' }
  installed = [
    { botId: 'first', packageId: 'humanana', version: '1.0.0', name: 'First Humanana' },
    { botId: 'second', packageId: 'humanana', version: '1.0.0', name: 'Second Humanana' },
    { botId: 'other', packageId: 'reviewer', version: '1.0.0', name: 'Reviewer' },
  ]
  snapshots.set('/agent/mexerica-bot-packages/bots/first', {
    ...installedPackage,
    packageId: 'humanana',
    requirements: [{ ...card.requirements[0], state: 'ready' }],
    routineChecks: [
      { key: 'rascunhos-do-dia', state: 'on', name: 'First drafts', id: 'trigger-first' },
    ],
  })
  snapshots.set('/agent/mexerica-bot-packages/bots/second', {
    ...installedPackage,
    packageId: 'humanana',
    routineChecks: [
      { key: 'rascunhos-do-dia', state: 'off', name: 'Second drafts', id: 'trigger-second' },
      { key: 'voz-em-dia', state: 'unverified' },
    ],
  })
  const closed: string[] = []

  await render(<Rows onNavigate={() => closed.push('picker')} />)
  await act(async () => dom.document.querySelector('button')?.click())
  await settle()

  const rowText = (name: string) =>
    [...dom.document.querySelectorAll('bdi')].find((el) => el.textContent === name)?.closest('li')
      ?.textContent ?? ''

  assert.match(rowText('First Humanana'), /Allowed.*First draftsOn/)
  assert.match(rowText('Second Humanana'), /Unavailable.*Second draftsOff/)
  assert.ok(calls.some(({ path }) => path.endsWith('/teams/team/installed')))
  assert.ok(!calls.some(({ path }) => path.endsWith('/bots/other')))
  await press('Open Second drafts')
  assert.deepEqual(opened, [['team', 'trigger-second']])
  // Every Agent has its way to the list, where a routine is turned on.
  const lists = [...dom.document.querySelectorAll('button')].filter(
    (item) => item.textContent === 'Open automations',
  )

  assert.equal(lists.length, 2)
  await act(async () => lists[1]?.click())
  assert.deepEqual(openedEditors, [['second', 'automations']])
  assert.deepEqual(closed, ['picker'])
  assert.ok(calls.every(({ method }) => method === 'GET'))
})

test('a Bot of someone else asks nothing, and one from no package shows nothing', async () => {
  const other = await render(<BotPackageSection teamId="team" bot="bot" owned={false} />)

  assert.equal(other.innerHTML, '')
  assert.ok(calls.every((call) => !call.path.includes('/bots/')))
  await unmount()
  const plain = await render(<BotPackageSection teamId="team" bot="plain" owned />)

  assert.equal(plain.innerHTML, '')
})

test('Humanana opens a verified routine by id and sends an unverified one to the same Agent’s settings', async () => {
  catalogCard = { ...card, id: 'humanana' }
  elsewhere = {
    ...installedPackage,
    packageId: 'humanana',
    routineChecks: [
      { key: 'rascunhos-do-dia', state: 'off', id: 'imported-trigger', name: 'My drafts' },
      { key: 'voz-em-dia', state: 'unverified' },
    ],
  }
  await render(<BotPackageSection teamId="team" bot="bot" owned />)

  for (const text of ['My drafts', 'Off', 'Voice up to date', 'Unverified'])
    assert.ok(page().includes(text), text)
  await press('Open My drafts')
  assert.deepEqual(opened, [['team', 'imported-trigger']])
  await press('Open automations')
  assert.deepEqual(openedEditors, [['bot', 'automations']])
  assert.ok(calls.every(({ method }) => method === 'GET'))
})

test('a failed routine read offers a retry and never links an unchecked result', async () => {
  elsewhere = {
    ...installedPackage,
    packageId: 'humanana',
    routineChecks: [{ key: 'rascunhos-do-dia', state: 'unread' }],
  }
  await render(<BotPackageSection teamId="team" bot="bot" owned />)
  assert.ok(page().includes('Could not check routines'))
  assert.equal(button('Open automation'), undefined)
  const before = calls.length

  await press('Try again')
  assert.equal(calls.length, before + 1)
})

test('any package with routines is checked, and a deleted one says so', async () => {
  elsewhere = {
    ...installedPackage,
    routineChecks: [
      { key: 'rascunhos-do-dia', state: 'off', id: 'imported-trigger', name: 'My drafts' },
      { key: 'voz-em-dia', state: 'deleted' },
    ],
  }
  await render(<BotPackageSection teamId="team" bot="bot" owned />)

  const row = [...dom.document.querySelectorAll('li')].find((item) =>
    item.textContent?.includes('Voice up to date'),
  )

  assert.match(row?.textContent ?? '', /Deleted/u)
  assert.equal(row?.querySelector('button'), null)
  assert.ok(!page().includes('Unverified'))
  assert.ok(button('Open automations'))
})

test('a note being written survives a failed new reading and the way to the automations', async () => {
  const shown: string[] = []

  elsewhere = {
    ...installedPackage,
    routineChecks: [{ key: 'rascunhos-do-dia', state: 'off', id: 'one', name: 'My drafts' }],
  }
  await render(
    <BotPackageSection
      teamId="team"
      bot="bot"
      owned
      onOpenAutomations={() => shown.push('automations')}
    />,
  )
  await press('Add note')
  const notes = () => dom.document.querySelectorAll('textarea').length

  assert.equal(notes(), 3)
  offline = true
  await act(() => refreshPackages('team'))
  await settle()
  assert.equal(notes(), 3)
  await press('Open automations')
  assert.deepEqual(shown, ['automations'])
  assert.deepEqual(openedEditors, [])
  assert.equal(notes(), 3)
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

test('an unsaved edit survives a conflict and an update, with what changed elsewhere', async () => {
  conflict = true
  await render(<BotPackageSection teamId="team" bot="bot" owned />)
  await press('Remove note 1')
  elsewhere = {
    ...installedPackage,
    revision: 2,
    memories: [...installedPackage.memories, { id: 'c', text: 'Third note' }],
  }
  await press('Save')
  assert.equal(button('Save')?.hasAttribute('disabled'), false)
  await press('Update')
  conflict = false
  await press('Save')
  assert.deepEqual(calls.findLast((call) => call.method === 'PUT')?.body, {
    revision: 2,
    memories: [
      { id: 'b', text: 'Second note' },
      { id: 'c', text: 'Third note' },
    ],
  })
})

test('the commands are offered in the Bot’s chat and in its topics, and nowhere else', async () => {
  installed = [{ botId: 'bot', packageId: 'reviewer', version: '1.0.0', name: 'My reviewer' }]
  noteTopicOf('topic', 'bot')
  for (const [session, shown] of [
    ['bot', 'review'],
    ['topic', 'review'],
    ['other', ''],
  ] as const) {
    const view = await render(<Commands session={session} />)

    assert.equal(view.textContent, shown, session)
    await unmount()
  }
})

test('the sheet opens with no button focused, so Enter starts nothing unseen', async () => {
  await render(<Rows />)
  await act(async () => dom.document.querySelector('button')?.click())
  await settle()
  assert.notEqual(dom.document.activeElement?.tagName, 'BUTTON')
})

test('a Bot migrated with private skills shows their names without internal package metadata', async () => {
  elsewhere = {
    ...installedPackage,
    packageId: 'migration:writer',
    commands: [],
    memories: [],
    requirements: [],
  }
  await render(<BotPackageSection teamId="team" bot="bot" owned />)
  assert.ok(page().includes('review-text'))
  assert.ok(page().includes('How to review'))
  assert.ok(!page().includes('migration:'))
  assert.equal(button('Save'), undefined)
})

test('find the Brazil tax Agent, inspect its guide and add it without connections or active schedules', async () => {
  const { listBotPackages } = await import('../../../electron/mexerica/bot-packages/catalog')
  const { BotTemplatePicker } = await import('../../components/channels/BotTemplatePicker')
  const chats: string[] = []

  routineConnectionsOffered = true
  catalogCard = listBotPackages().find((entry) => entry.id === 'gestao-tributaria-br')!
  await render(
    <BotTemplatePicker
      onPick={() => {}}
      onClose={() => {}}
      packages={{ teamId: 'team', onOpen: (id) => chats.push(id) }}
    />,
  )

  const search = dom.document.querySelector('input[type="search"]')

  assert.ok(search)
  await act(async () => {
    const setValue = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!

    setValue.call(search, 'Tax Brazil')
    search.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  await settle()
  assert.ok(!page().includes('Reviewer'))
  const row = [...dom.document.querySelectorAll('button')].find((item) =>
    item.textContent?.includes('Tax Management BR'),
  )

  assert.ok(row?.textContent?.includes('business accounting in Brazil'))
  await act(async () => row.click())
  await settle()
  for (const text of ['/inicio', '/guia', '/pgfn', '/china', 'They arrive turned off.']) {
    assert.ok(page().includes(text), text)
  }
  assert.equal(page().split('When you turn it on, it uses no connections.').length - 1, 6)
  await press('Add Agent')
  assert.deepEqual(imports, [
    catalogCard.id,
    {
      botKeys: [catalogCard.id],
      chatKeys: [],
      enableSchedules: false,
      scheduleActivationConfirmed: false,
    },
  ])
  assert.deepEqual(chats, ['private'])
  assert.deepEqual(started, [])
})

test('the translated fiscal catalog card is searchable by topic', async () => {
  const { listBotPackages } = await import('../../../electron/mexerica/bot-packages/catalog')
  const { filterBotTemplates } = await import('../../components/channels/botTemplateSearch')
  const { searchable } = await import('./contract')
  const { catalogMessages, localizePackageCard } = await import('./texts')
  const messages = await catalogMessages()
  const cards = listBotPackages().map((card) => searchable(localizePackageCard(card, messages)))

  for (const term of [
    'Tax Brazil',
    'Tax Management BR',
    'accounting',
    'PGFN',
    'Simples Nacional',
  ]) {
    const found = filterBotTemplates(cards, term)

    assert.ok(
      found.some((entry) => entry.id === 'gestao-tributaria-br'),
      term,
    )
  }
})
