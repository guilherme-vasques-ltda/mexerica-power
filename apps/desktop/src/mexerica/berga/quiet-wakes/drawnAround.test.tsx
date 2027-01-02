// One case for each thing the chat draws around a message: none of them may fold out of sight.
import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Message, Tab } from '../../../components/agent/panel/model'
import type { Part } from '../../../components/agent/panel/parts'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const answers: Record<string, unknown> = {}

Object.defineProperty(window, 'api', {
  configurable: true,
  value: new Proxy(
    {},
    {
      get: (_, name) =>
        name === 'apiUrlSync'
          ? () => 'https://mexerica.local'
          : async () => answers[String(name)] ?? { groups: [] },
    },
  ),
})

let stepResult: unknown = null

await mock.module('../../skyberga/useStepResult', () => ({
  useStepResult: () => stepResult,
  useResultLease: () => null,
  useHudResult: () => ({ hides: () => false }),
}))

const { createRoot } = await import('react-dom/client')
const { ConversationMessageList } =
  await import('../../../components/agent/panel/conversationMessageList')
const { startVisit, endVisit } = await import('../../mark-unread/visits')
const { setActivityDetailLevel } = await import('../../activity-detail/preference')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')
const user = { id: 'u', name: 'Ana', username: 'ana', email: 'ana@example.invalid' }

const wake: Message = {
  id: 'w',
  role: 'user',
  createdAt: 1,
  parts: [{ type: 'text', text: 'Internal wake' }],
  metadata: {
    version: 1,
    sender: { type: 'system', id: 'berga', displayName: 'Berga' },
    source: 'agent.resource',
    sentAt: '2027-01-02T12:00:00.000Z',
    bergaWake: 'quiet',
  },
}
const tool = (toolName: string, input: unknown = {}, output: unknown = 'ok'): Part => ({
  type: 'tool',
  toolCallId: toolName,
  toolName,
  input,
  output,
  state: 'output-available',
})
const turnKey: Part = { type: 'data-mexerica-turn', data: { turnKey: 'round-1' } }
const silent: Part[] = [tool('Read'), { type: 'text', text: '(no response)' }, turnKey]
const noop = () => {}
let unmount = noop
let sessions = 0

async function draw({
  reply = {},
  opening = {},
  tab: extra = {},
}: { reply?: Partial<Message>; opening?: Partial<Message>; tab?: Partial<Tab> } = {}) {
  const container = document.createElement('div')
  const sessionId = `s${++sessions}`
  const messages: Message[] = [
    { ...wake, ...opening },
    { id: 'a', role: 'assistant', createdAt: 2, parts: silent, ...reply },
  ]
  const tab = {
    id: sessionId,
    sessionId,
    title: 'Berga',
    messages,
    streaming: false,
    error: null,
    credentialAccess: {},
    ...extra,
  } as unknown as Tab

  document.body.append(container)
  const root = createRoot(container)

  unmount = () => {
    act(() => root.unmount())
    endVisit(sessionId)
  }
  const list = createElement(ConversationMessageList, {
    tab,
    teamId: 'team-1',
    lastMsg: tab.messages.at(-1),
    now: 0,
    statusLabel: null,
    hasEarlier: false,
    captureEarlierAnchor: noop,
    isTeamAdmin: true,
    onRequestFeedbackComment: noop,
    onWaitingCardDrawn: () => undefined,
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const render = () =>
    act(async () => {
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(CurrentUserContext.Provider, { value: user }, list),
        ),
      )
      await new Promise((done) => setTimeout(done, 20))
    })

  await render()

  return { container, sessionId, render }
}

const folded = (container: Element) => container.textContent!.includes('Berga in the background')

/** Nothing folded, and what is drawn around the message is there. */
function shows(container: Element, text?: string) {
  assert.ok(!folded(container), 'the turn folded')
  assert.ok(container.textContent!.includes('Internal wake'))
  if (text) assert.ok(container.textContent!.includes(text), container.textContent!)
}

afterEach(() => {
  unmount()
  document.body.innerHTML = ''
  stepResult = null
  setActivityDetailLevel('everything')
  for (const name of Object.keys(answers)) delete answers[name]
})

test('with nothing drawn around it, the silent turn folds', async () => {
  assert.ok(folded((await draw()).container))
})

test('the Changes card and its Undo', async () => {
  answers.mexericaCheckpoints = [
    {
      checkpointId: 'c1',
      turnKey: 'round-1',
      startedAt: 1,
      endedAt: 2,
      created: 0,
      modified: 1,
      deleted: 0,
      more: 0,
      undone: false,
    },
  ]
  const { container } = await draw()

  shows(container, 'Changes')
  assert.ok([...container.querySelectorAll('button')].some((b) => b.textContent === 'Undo'))
})

const receipt = (saved = 0): Part => ({
  type: 'data-mexerica-proof',
  data: {
    read: { files: 1, pages: 0, searches: 0 },
    done: { files: saved, messages: 0, commands: 0, other: 0 },
    asked: 0,
    failed: 0,
    unconfirmed: 0,
    refused: 0,
    items: [],
  },
})

for (const level of ['everything', 'zen'] as const)
  test(`a receipt of more than reading keeps the turn open: ${level}`, async () => {
    setActivityDetailLevel(level)
    const saved = await draw({ reply: { parts: [...silent, receipt(1)] } })

    // Zen mode draws no line of saved files, and the turn stays open all the same.
    shows(saved.container, level === 'zen' ? undefined : 'Files saved')
    unmount()
    document.body.innerHTML = ''
    const sent = receipt()

    Object.assign((sent as { data: { done: object } }).data.done, { messages: 1 })
    shows((await draw({ reply: { parts: [...silent, sent] } })).container)
    unmount()
    document.body.innerHTML = ''
    const failed = receipt()

    Object.assign((failed as { data: object }).data, { failed: 1 })
    shows((await draw({ reply: { parts: [...silent, failed] } })).container)
  })

for (const level of ['everything', 'zen'] as const)
  test(`three wakes that only read fold into one line: ${level}`, async () => {
    setActivityDetailLevel(level)
    const memory: Part = {
      type: 'memory-provenance',
      id: 'm',
      sessionId: 's',
      personalIds: ['one'],
      teamIds: [],
      fetchedIds: [],
      fetchedCount: 0,
      createdAt: '2027-01-02T12:00:00.000Z',
    }
    const parts: Part[] = [{ type: 'reasoning', text: 'Nothing new.' }, memory, ...silent]
    const messages = [1, 2, 3].flatMap((n): Message[] => [
      { ...wake, id: `w${n}` },
      { id: `a${n}`, role: 'assistant', createdAt: 2, parts: [...parts, receipt()] },
    ])
    const { container } = await draw({ tab: { messages } })
    const toggle = container.querySelector<HTMLButtonElement>('[data-chat-fold-toggle]')!

    assert.equal(toggle.textContent, 'Berga in the background · 3')
    assert.ok(!container.textContent!.includes('Files read'))
    await act(async () => toggle.click())
    // Zen mode never draws a receipt of reads, folded or not.
    assert.equal(
      container.querySelectorAll('[data-chat-fold] [data-proof-line]').length,
      level === 'zen' ? 0 : 3,
    )
  })

test('the checklist the turn ended with', async () => {
  const todos = tool('TodoWrite', { todos: [{ content: 'Call Ana', status: 'pending' }] })
  const parts: Part[] = [todos, { type: 'text', text: 'Noted.' }]

  const { container } = await draw({ reply: { parts } })

  shows(container, 'Noted.')
  assert.ok(container.textContent!.includes('View checklist'))
})

test('the chip of a local server', async () => {
  const run = tool('mcp__nuphos__local_exec', {}, 'Ready on http://localhost:4123')
  const parts: Part[] = [run, { type: 'text', text: 'It is running.' }]

  shows((await draw({ reply: { parts } })).container, 'localhost:4123')
})

test('the Undo of a rewind', async () => {
  const rewinds = [{ id: 'r', messageId: 'a', at: '2027-01-02T12:00:00.000Z', hidden: 2 }]
  const { container } = await draw({ tab: { canRewind: true, rewinds } as Partial<Tab> })

  shows(container, 'Messages set aside')
})

test('the unread line', async () => {
  startVisit(`s${sessions + 1}`, 'a')
  const { container } = await draw()

  shows(container)
  assert.ok(container.querySelector('[data-unread-from-here]'))
})

test('a turn the Agent resumed by itself', async () => {
  shows((await draw({ reply: { turnOrigin: 'autonomous' } })).container, 'Resumed automatically')
})

test('a reaction on the reply', async () => {
  const reactions: Message['reactions'] = [
    { emoji: '👍', by: [{ type: 'user', id: 'u', name: 'Ana' }] },
  ]
  const { container } = await draw({ reply: { reactions } })

  shows(container)
  assert.ok(container.querySelector('[data-reactions]'))
})

test('the result of a step', async () => {
  stepResult = { messageId: 'w', status: 'running', lines: [], teamId: 'team-1' }
  shows((await draw()).container)
})

test('files pushed for download', async () => {
  answers.fileTransferListDownloads = {
    groups: [
      {
        groupId: 'g1',
        createdAt: '2027-01-02T12:00:00.000Z',
        files: [{ fileName: 'report.pdf', size: 10, status: 'ready' }],
      },
    ],
  }
  shows((await draw()).container, 'report.pdf')
})

test('a video kept on this computer', async () => {
  answers.mexericaListLocalVideos = ['w']
  shows((await draw({ tab: { sessionId: 'video' } })).container)
})
