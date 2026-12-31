// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentInputRequest } from '../../api/agent-types'
import type { ReactNode } from 'react'

mock.module('../../components/agent/MessageResponse', () => ({
  MessageResponse: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))

const dom = new Window()
const SECRET = 'hunter2'
const listeners = new Set<(payload: { streamId: string; event: object }) => void>()
// What left the window for the conversation, and the secrets written on the Bot's computer.
const lines: { streamId: string; decisionReplyTo?: string; messages: unknown[] }[] = []
const saved: string[] = []
let open: AgentInputRequest[] = []
let mentionsFail = false
/** What the server answers the next line with. */
let answer: object[] = []

Object.assign(dom, {
  api: new Proxy(
    {
      agentListConversations: async (_team: string, query: { pendingDecision?: boolean }) => ({
        conversations: query?.pendingDecision
          ? [{ sessionId: 's', title: 'Task', isOwner: true, canManage: true, inputRequests: open }]
          : [],
      }),
      agentListChannelMentions: async () => {
        if (mentionsFail) throw new Error('unavailable')

        return { mentions: [] }
      },
      mexericaPersonalInboxList: async () => null,
      agentSaveSecret: async (_s: string, _n: string, value: string) => {
        saved.push(value)

        return { path: `/run/secrets/${String(saved.length)}` }
      },
      onAgentEvent: (listener: (payload: { streamId: string; event: object }) => void) => {
        listeners.add(listener)

        return () => listeners.delete(listener)
      },
      agentStart: async (args: (typeof lines)[number]) => {
        lines.push(args)
        setTimeout(() => {
          for (const event of [...answer, { type: 'end' }])
            for (const listener of [...listeners]) listener({ streamId: args.streamId, event })
        }, 10)
      },
    } as Record<string, unknown>,
    {
      get: (target, key: string) =>
        target[key] ??
        (key.startsWith('on') ? () => () => {} : () => Promise.reject(new Error(key))),
    },
  ),
})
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
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../lib/query/client')
const { toastManager } = await import('../../components/ui/toast')
const { InboxView } = await import('../InboxView')
const { reloadListings } = await import('./inboxListing')

const toasts: string[] = []

toastManager.add = ((toast: { title?: ReactNode; description?: ReactNode }) => {
  toasts.push([toast.title, toast.description].filter(Boolean).join(' / '))

  return ''
}) as typeof toastManager.add

const box = dom.document.createElement('div')
const root = createRoot(box as unknown as HTMLElement)

dom.document.body.append(box)
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 40)))
const shown = () => box.textContent ?? ''
const pasted = () => box.querySelector('input')

async function sendSecret() {
  await act(async () => {
    const field = pasted()!

    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
      field,
      SECRET,
    )
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  await act(async () =>
    [...box.querySelectorAll('button')]
      .find((button) => button.textContent === 'Send securely')
      ?.click(),
  )
  await settle()
}

const secret = (id: string, askedAt: string): AgentInputRequest => ({
  id,
  category: 'credential',
  question: `The key of the site (${id})`,
  secretName: 'API_KEY',
  askedAt,
  status: 'open',
})

const refused = [
  {
    type: 'error',
    error:
      'Agent chat request failed with forbidden (HTTP 403 Forbidden).\nYou can only view this conversation\ncontext=streamId=x',
  },
]

for (const [name, events, card, toast] of [
  [
    'the server refuses it',
    refused,
    'Could not send the message · You do not have access to this.',
    'Could not send your answer / You do not have access to this.',
  ],
  [
    'the runtime takes none now',
    [{ type: 'runtime-not-ready' }],
    "Could not send the message · The AI isn't ready yet",
    "Could not send your answer / The AI isn't ready yet",
  ],
  [
    'no answer comes',
    [{ type: 'chat-unconfirmed' }],
    'Could not confirm what happened to this message.',
    'Could not confirm what happened to this message.',
  ],
] as const)
  test(`a secret's reply: ${name}, so the card is back, empty, and says so`, async () => {
    lines.length = 0
    saved.length = 0
    toasts.length = 0
    const id = `q-${name}`

    open = [secret(id, '2026-12-20T12:00:00Z')]
    answer = [...events]
    await act(async () => {
      queryClient.clear()
      root.render(
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(InboxView, { teamId: 'team', refreshKey: 0, onOpenConversation: () => {} }),
        ),
      )
    })
    await settle()
    await sendSecret()
    await settle()

    // What the person reads, on the card and wherever they went meanwhile.
    assert.ok(shown().includes(card), shown())
    assert.deepEqual(toasts, [toast])
    // The secret went to the Bot's computer alone: it is typed again, never kept or shown.
    assert.equal(pasted()?.value, '')
    assert.deepEqual(saved, [SECRET])
    assert.doesNotMatch(JSON.stringify([lines, toasts]) + box.innerHTML, new RegExp(SECRET))
    assert.equal(lines.length, 1, 'nothing is sent again by itself')

    answer = [{ type: 'queued' }]
    await sendSecret()
    assert.equal(lines.length, 2)
    assert.equal(lines[1]?.decisionReplyTo, id)
    assert.match(JSON.stringify(lines[1]?.messages), /\/run\/secrets\/2/)
    open = []
    await act(async () => reloadListings())
    await settle()
    assert.equal(pasted(), null)
    assert.equal(toasts.length, 1)
    assert.equal(listeners.size, 0)
    await act(async () => root.render(null))
  })

test('a failed mention read offers retry without claiming the inbox is empty', async () => {
  queryClient.clear()
  mentionsFail = true
  open = []
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(InboxView, { teamId: 'team', refreshKey: 0, onOpenConversation: () => {} }),
      ),
    ),
  )
  await settle()
  assert.match(shown(), /Could not load the items/)
  assert.doesNotMatch(shown(), /all caught up/)
  mentionsFail = false
  const retry = [...box.querySelectorAll('button')].find((b) => b.textContent === 'Retry')

  assert.ok(retry)
  await act(async () => retry.click())
  await settle()
  assert.match(shown(), /all caught up/)
  assert.doesNotMatch(shown(), /Could not load the items/)
  await act(async () => root.render(null))
})
