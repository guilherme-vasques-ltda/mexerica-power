import assert from 'node:assert/strict'

import { beforeEach, mock, spyOn, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useEffect, useState } from 'react'

import { isMac } from '../../../lib/platform'

import type { AgentConversation, AgentInputRequest } from '../../../api/agent-types'
import type { WorkspaceTabContextValue } from '../../../hooks/useWorkspaceTab'
import type { ReactNode } from 'react'

mock.module('../MessageResponse', () => ({
  MessageResponse: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))

const dom = new Window()
let open: AgentInputRequest[] = []

Object.assign(dom, {
  api: new Proxy(
    {
      agentListConversations: async (_team: string, query: { pendingDecision?: boolean }) => ({
        conversations: query?.pendingDecision
          ? ([
              {
                sessionId: 's',
                title: 'Fair',
                isOwner: true,
                canManage: true,
                inputRequests: open,
              },
            ] as unknown as AgentConversation[])
          : [],
      }),
      agentListChannelMentions: async () => ({ mentions: [] }),
      agentAnswerDecision: async (_session: string, id: string) => {
        sent.push(id)

        return { ok: true }
      },
      agentDecideToolApproval: async (_session: string, id: string) => {
        sent.push(id)

        return { ok: true }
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
  HTMLTextAreaElement: dom.HTMLTextAreaElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../../lib/query/client')
const { AuthorizationApprovalActions } = await import('./AuthorizationActions')
const { ChoiceCard } = await import('./ChoiceCard')
const { ConnectCardContext } = await import('./connectCardContext')
const { AuthorizationActionContext } = await import('./parts')
const { useToolApproval } = await import('../../channels/useToolApproval')
const { WorkspaceTabContext } = await import('../../../hooks/useWorkspaceTab')
const { InboxView } = await import('../../../views/InboxView')

const sent: string[] = []
const box = dom.document.createElement('div')
const root = createRoot(box as unknown as HTMLElement)
let ahead = 0
const clock = performance.now.bind(performance)

spyOn(performance, 'now').mockImplementation(() => clock() + ahead)
dom.document.body.append(box)
/** `ms` later, as the time of the presses goes. */
const later = (ms: number) => {
  ahead += ms
}
const show = async (node: ReactNode) => {
  await act(async () =>
    root.render(
      node && createElement(QueryClientProvider, { client: queryClient }, node, <Composer />),
    ),
  )
  await act(() => Bun.sleep(20))
}

/** The message box under the cards: a key that no card took reaches it. */
function Composer() {
  return <textarea aria-label="Message" onKeyDown={(event) => reached.push(event.key)} />
}
const reached: string[] = []

/** The approvals of a running turn: the last that waits shows its buttons, the next once it is answered. */
const turnAsks: { ask?: (id: string) => void } = {}

function Turn({ ids }: { ids: string[] }) {
  const [waiting, setWaiting] = useState(ids)

  useEffect(() => {
    turnAsks.ask = (id) => setWaiting((now) => [...now, id])
  }, [])

  return (
    <AuthorizationActionContext.Provider
      value={{
        activeToolCallId: waiting.at(-1) ?? null,
        readOnly: false,
        decide: (id) => {
          sent.push(id)
          setWaiting((now) => now.filter((other) => other !== id))
        },
      }}
    >
      {waiting.map((id) => (
        <AuthorizationApprovalActions key={id} toolCallId={id} />
      ))}
    </AuthorizationActionContext.Provider>
  )
}

/** The questions of a conversation, all with their buttons at once. */
function Questions() {
  return (
    <ConnectCardContext.Provider
      value={{ send: () => {}, answer: (_answer, card) => void sent.push(card.toolCallId) }}
    >
      {['q1', 'q2'].map((id) => (
        <ChoiceCard
          key={id}
          toolCallId={id}
          category="preference"
          question={id}
          options={['The square', 'The stalls']}
          state="open"
        />
      ))}
    </ConnectCardContext.Provider>
  )
}

/** The approvals of a Bot's chat, answered one at a time. */
function BotApprovals() {
  const [id, setId] = useState('A')

  return <BotApproval key={id} id={id} onAnswered={() => setId('B')} />
}
function BotApproval({ id, onAnswered }: { id: string; onAnswered: () => void }) {
  const { decide } = useToolApproval('bot', id, 'team')

  return (
    <button type="button" onClick={() => void decide('allow').then(onAnswered)}>
      Approve {id}
    </button>
  )
}

const key = (of: Partial<KeyboardEvent>) =>
  act(async () => {
    const caret = dom.document.activeElement

    ;(caret?.isConnected ? caret : dom.document.body).dispatchEvent(
      new dom.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...(of as object) }),
    )
  })
const MOD = isMac ? { metaKey: true } : { ctrlKey: true }
const approve = (repeat = false) => key({ key: 'Enter', code: 'Enter', repeat, ...MOD })
const option = (n: number) =>
  key({ key: String(n), code: `Digit${String(n)}`, altKey: true, ...MOD })
const button = (label: string) =>
  [...box.querySelectorAll('button')].find((b) => b.textContent?.includes(label))
/** A click; `nth` counts the clicks of a double one, as the system does. */
const click = (label: string, nth = 1) =>
  act(async () =>
    button(label)?.dispatchEvent(
      new dom.MouseEvent('click', { bubbles: true, cancelable: true, detail: nth }),
    ),
  )
const inbox = () => (
  <WorkspaceTabContext.Provider value={{ isActive: true } as WorkspaceTabContextValue}>
    <InboxView teamId="team" refreshKey={0} onOpenConversation={() => {}} />
  </WorkspaceTabContext.Provider>
)
const listed = (ids: string[]) =>
  ids.map((id, at): AgentInputRequest => ({
    id,
    category: 'preference',
    question: `Question ${id}`,
    options: ['Yes', 'No'],
    askedAt: `2026-12-20T12:0${String(at)}:00Z`,
    status: 'open',
  }))

beforeEach(async () => {
  await show(null)
  sent.length = 0
  reached.length = 0
  queryClient.clear()
  // Whatever the last test pressed is over.
  later(1_000)
  await key({ key: 'Shift' })
  await key({ key: 'a', code: 'KeyA' })
  reached.length = 0
})

const turn = async (...ids: string[]) => {
  await show(null)
  await show(<Turn ids={ids} />)
  box.querySelector('textarea')?.focus()
  later(600)
}

test('a shortcut pressed twice approves one card, and the next takes a press of its own', async () => {
  for (const gap of [60, 300, 450]) {
    sent.length = 0
    await turn('A', 'B')
    await approve()
    later(gap)
    await approve()
    assert.deepEqual(sent, ['B'], `${String(gap)} ms`)
    assert.ok(button('Approve'), 'the next card waits, with its buttons')
    later(600)
    await approve()
    assert.deepEqual(sent, ['B', 'A'])
  }
})

test('a shortcut held down approves one card and sends nothing from the message box', async () => {
  await turn('A', 'B')
  await approve()
  for (let i = 0; i < 40; i++) {
    later(33)
    await approve(true)
  }
  assert.deepEqual(sent, ['B'])
  await turn('C')
  await approve()
  later(200)
  await approve()
  assert.deepEqual(sent, ['B', 'C'])
  assert.deepEqual(reached, [])
})

test('a card that has just come takes no key, and a moment later it does', async () => {
  await turn('A')
  await approve()
  later(1_200)
  await act(async () => turnAsks.ask?.('B'))
  later(300)
  await approve()
  assert.deepEqual(sent, ['A'])
  later(600)
  await approve()
  assert.deepEqual(sent, ['A', 'B'])
})

test('the second click of a double one presses nothing; a click of its own waits for nothing', async () => {
  await turn('A', 'B')
  await click('Approve')
  await click('Approve', 2)
  await click('Approve', 3)
  assert.deepEqual(sent, ['B'])
  await click('Approve')
  assert.deepEqual(sent, ['B', 'A'])
})

test('two questions on screen are answered as fast as by two keys, and not by one pressed twice', async () => {
  await show(<Questions />)
  box.querySelector('textarea')?.focus()
  later(600)
  await option(1)
  later(100)
  await option(1)
  assert.deepEqual(sent, ['q1'])
  await option(2)
  assert.deepEqual(sent, ['q1', 'q2'])
})

test("a double click on an approval of a Bot's chat never answers the one that takes its place", async () => {
  await show(<BotApprovals />)
  await click('Approve A')
  await click('Approve B', 2)
  assert.deepEqual(sent, ['A'])
  await click('Approve B')
  assert.deepEqual(sent, ['A', 'B'])
})

test('in the Inbox, one press answers one question, and the next one waits for its own', async () => {
  open = listed(['one', 'two', 'three', 'four'])
  await show(inbox())
  const digit = (repeat = false) => key({ key: '1', code: 'Digit1', repeat })

  await digit()
  assert.equal(sent.length, 1)
  for (let i = 0; i < 20; i++) {
    later(33)
    await digit(true)
  }
  later(200)
  await digit()
  assert.equal(sent.length, 1)
  await click('Yes')
  assert.equal(sent.length, 2)
  await click('Yes', 2)
  assert.equal(sent.length, 2)
  later(600)
  await digit()
  assert.equal(sent.length, 3)
})

test('two keys of a keyboard that does not name them are two presses, and one is one', async () => {
  open = listed(['five', 'six', 'seven'])
  await show(inbox())
  for (const digit of ['1', '1', '2']) {
    await key({ key: digit })
    later(100)
  }
  assert.equal(sent.length, 2)
})
