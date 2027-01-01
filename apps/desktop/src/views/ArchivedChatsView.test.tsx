import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { BotDeletion, BotDeletionOp } from '../../shared/mexerica/bot-deletion'

const VIEWER = { id: 'viewer', name: 'Test', username: 'test', email: '' }
const at = '2026-12-01T10:00:00.000Z'
const row = (sessionId: string, title: string, owner: string, avatar?: string) => ({
  sessionId,
  title,
  avatar,
  isOwner: owner === VIEWER.id,
  owner: { id: owner, name: owner },
  archivedAt: at,
  createdAt: at,
  updatedAt: at,
  lastMessageAt: at,
})
const ROWS = [
  row('bot-1', 'Suporte', VIEWER.id, 'mexeriquinha-01'),
  row('bot-2', 'Vendas', 'someone', 'mexeriquinha-02'),
  row('task-1', 'Revisar', VIEWER.id),
]
const PREVIEW = {
  name: 'Suporte',
  busy: false,
  files: { count: 3, bytes: 2_500_000, onComputer: 0 },
  documents: { count: 2, bytes: 1_500_000, onComputer: 1 },
  messages: 12,
  topics: 1,
  triggers: 0,
  whatsapp: false,
  keepsTasks: 4,
  keepsGroups: 0,
  keepsDocuments: 1,
}

let botDeletion: true | undefined
let busy = false
let deletions: BotDeletion[] = []
let refuse: string | undefined
const asked: BotDeletionOp[] = []
const dom = new Window()

Object.defineProperty(dom.HTMLElement.prototype, 'animate', { value: undefined })
Object.defineProperty(dom, 'api', {
  value: {
    mexericaStorageCapabilities: async () => ({
      botStorage: true,
      shared: false,
      quota: false,
      botDeletion,
    }),
    agentListConversations: async () => ({
      conversations: ROWS.filter(({ sessionId }) => !deletions.some(({ id }) => id === sessionId)),
      hasMore: false,
      nextCursor: null,
    }),
    mexericaBotDeletion: async (_team: string, op: BotDeletionOp) => {
      asked.push(op)
      if (op.kind === 'list') return deletions
      if (op.kind === 'preview') return { ...PREVIEW, busy }
      if (refuse)
        throw new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: 'x', code: refuse })}`)
      deletions = [{ id: op.sessionId, name: 'Suporte', state: 'running' }]

      return deletions[0]
    },
  },
})
mock.module('posthog-js', () => ({ default: {} }))

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  IntersectionObserver: dom.IntersectionObserver,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: (element: Element) => dom.getComputedStyle(element as never),
  requestAnimationFrame: (callback: FrameRequestCallback) => dom.requestAnimationFrame(callback),
  cancelAnimationFrame: (id: number) => dom.cancelAnimationFrame(id),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const { createRoot } = await import('react-dom/client')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../lib/query/client')
const { CurrentUserContext } = await import('../hooks/useCurrentUser')
const { ArchivedChatsView } = await import('./ArchivedChatsView')

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 80)))
const body = dom.document.body as unknown as HTMLElement
const buttons = (text: string) =>
  [...body.querySelectorAll('button')].filter((b) => b.textContent === text)
const click = async (element: HTMLElement | undefined) => {
  assert.ok(element)
  await act(async () => element.click())
  await settle()
}
const type = async (text: string) => {
  const input = body.querySelector<HTMLInputElement>('[role="dialog"] input')!

  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}

async function show(run: () => Promise<void>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <CurrentUserContext value={VIEWER}>
          <ArchivedChatsView
            teamId="team"
            userId={VIEWER.id}
            filter=""
            refreshKey={0}
            onOpenConversation={() => {}}
          />
        </CurrentUserContext>
      </QueryClientProvider>,
    ),
  )
  await settle()
  await settle()
  try {
    await run()
  } finally {
    await act(() => root.unmount())
    body.replaceChildren()
    queryClient.clear()
    botDeletion = undefined
    busy = false
    deletions = []
    refuse = undefined
    asked.length = 0
  }
}

test('a server that does not offer it keeps the action off and is never asked', () =>
  show(async () => {
    assert.deepEqual(
      buttons('Delete…').map((b) => b.disabled),
      [true],
    )
    assert.ok(body.textContent.includes('Deleting archived items isn’t available.'))
    assert.deepEqual(asked, [])
  }))

test('only the person’s own Bot can be deleted, once its name is typed', async () => {
  botDeletion = true
  await show(async () => {
    assert.deepEqual(
      buttons('Delete…').map((b) => b.disabled),
      [false],
    )
    await click(buttons('Delete…')[0])
    const dialog = body.querySelector('[role="dialog"]')!

    assert.ok(dialog.textContent.includes('Delete Suporte?'))
    assert.ok(dialog.textContent.includes('There is no undo.'))
    assert.ok(dialog.textContent.includes('Jobs, channels and shared files stay.'))
    assert.ok(!dialog.textContent.includes('Will be deleted'))
    await click(buttons('View details')[0])
    assert.ok(dialog.textContent.includes('3 · 2.5 MB'))
    assert.ok(dialog.textContent.includes('The Agent’s documents2 · 1.5 MB'))
    assert.ok(dialog.textContent.includes('Personal documents it could open1'))
    assert.ok(dialog.textContent.includes('Files kept on your computer are deleted when it is on.'))
    assert.ok(dialog.querySelector('[aria-label="Will stay"]')!.textContent.includes('Jobs4'))
    assert.equal(buttons('Delete for good')[0]!.disabled, true)
    await type('suporte')
    assert.equal(buttons('Delete for good')[0]!.disabled, true)
    await type(' Suporte ')
    await click(buttons('Delete for good')[0])
    await settle()
    assert.equal(asked.filter(({ kind }) => kind === 'confirm').length, 1)
    assert.ok(body.textContent.includes('Deleting Suporte…'))
    assert.ok(!body.textContent.includes('freed'))
    assert.equal(buttons('Unarchive').length, 2)
  })
})

test('a refusal is said in the dialog and nothing leaves the list', async () => {
  botDeletion = true
  refuse = 'bot_working'
  await show(async () => {
    await click(buttons('Delete…')[0])
    await type('Suporte')
    await click(buttons('Delete for good')[0])
    assert.ok(
      body
        .querySelector('[role="alert"]')!
        .textContent.includes('This Agent is still working. Try again when it stops.'),
    )
    assert.equal(buttons('Unarchive').length, 3)
  })
})

test('a Bot at work cannot be confirmed', async () => {
  botDeletion = true
  busy = true
  await show(async () => {
    await click(buttons('Delete…')[0])
    assert.equal(body.querySelector('[role="dialog"] input'), null)
    assert.equal(buttons('Delete for good')[0]!.disabled, true)
  })
})

test('the space freed shows once the deletion is over, and a wait says why', async () => {
  botDeletion = true
  deletions = [
    { id: 'bot-1', name: 'Suporte', state: 'done', freed: { bytes: 2_500_000, files: 3 } },
    { id: 'bot-9', name: 'Antigo', state: 'running', waiting: 'computer' },
  ]
  await show(async () => {
    assert.ok(body.textContent.includes('Suporte was deleted'))
    assert.ok(body.textContent.includes('2.5 MB freed'))
    assert.ok(body.textContent.includes('Waiting for your computer to turn on.'))
  })
})
