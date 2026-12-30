import assert from 'node:assert/strict'

import { notifyManager, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useRef, useState } from 'react'

import type {
  DirectExcerptQuestionScope,
  DirectExcerptQuestionSource,
  ExcerptAnswer,
  ExcerptQuestion,
} from '../../../shared/mexerica/chat-summary'
import type { AgentConversationDetail, AgentPersistedMessage, ChannelAgent } from '../../api'
import type { UserInfo } from '../../types'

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
notifyManager.setScheduler(queueMicrotask)

let supported = true
let recheckMatches = true
let readError: Error | undefined
let waitForRecheck: Promise<boolean> | undefined
const reads: DirectExcerptQuestionScope[] = []
const rechecks: { scope: DirectExcerptQuestionScope; source: DirectExcerptQuestionSource }[] = []
const requests: {
  id: string
  body: ExcerptQuestion
  resolve: (value: ExcerptAnswer) => void
}[] = []
const cancellations: string[] = []
const sent: string[] = []
const api = {
  mexericaExcerptQuestionAvailable: async (
    scope: DirectExcerptQuestionScope,
    source?: DirectExcerptQuestionSource,
  ) => {
    if (source) rechecks.push({ scope, source })
    else reads.push(scope)
    if (readError) throw readError
    if (source) return waitForRecheck ?? recheckMatches

    return supported
  },
  mexericaAskExcerpt: (id: string, body: ExcerptQuestion) =>
    new Promise<ExcerptAnswer>((resolve) => requests.push({ id, body, resolve })),
  mexericaCancelExcerpt: async (id: string) => {
    cancellations.push(id)
  },
}

Object.assign(dom, {
  api: new Proxy(api, {
    get: (target, key) =>
      Reflect.get(target, key) ??
      (() =>
        new Promise<never>(() => {
          /* Unrelated API reads stay pending. */
        })),
  }),
})
const { createRoot } = await import('react-dom/client')
const { setStorageAccount } = await import('../../app/accountStorage')
const { Composer } = await import('../../components/agent/panel/Composer')
const { useLocalPromptSeed } =
  await import('../../components/agent/visualize/visualizePromptContext')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { ChannelQuoteScope } = await import('./ChannelQuoteScope')

const viewer = { id: 'viewer', name: 'Viewer', email: 'viewer@example.invalid' }
const bot = { sessionId: 'agent', title: 'Nara', ownerId: viewer.id }
const message: AgentPersistedMessage = {
  id: 'message',
  role: 'assistant',
  parts: [{ type: 'text', text: 'Wait 30 days' }],
}
const detail: AgentConversationDetail = {
  sessionId: 'principal',
  teamId: 'team',
  kind: 'channel',
  title: 'Nara',
  owner: viewer,
  isOwner: true,
  readOnly: false,
  generalAccess: 'none',
  faces: [{ id: bot.sessionId, name: bot.title, agent: {} }],
  agentSessionIds: [bot.sessionId],
  messages: [message],
  messageCount: 1,
  firstMessage: '',
  createdAt: '2026-01-01T00:00:00Z',
  lastActiveAt: '2026-01-01T00:00:00Z',
}
const pendingId = 'pending-message'
const askLabel = 'Ask about this excerpt'
const answer = { text: 'After 30 days', revision: 1790000000000 }
const tick = () => new Promise((resolve) => setTimeout(resolve, 35))
const page = document.createElement('div')

document.body.append(page)
let root: ReturnType<typeof createRoot> | undefined

function TestChat({
  chat = detail,
  agents = [bot],
  user = viewer,
  active = true,
  externalDirect = false,
}: {
  chat?: AgentConversationDetail
  agents?: ChannelAgent[]
  user?: typeof viewer
  active?: boolean
  externalDirect?: boolean
}) {
  const scroll = useRef<HTMLDivElement>(null)
  const [composer, setComposer] = useState<HTMLDivElement | null>(null)
  const scope = [user.id, chat.teamId, chat.sessionId].join('/')
  const prompt = useLocalPromptSeed(null, undefined, !chat.readOnly, scope)

  return (
    <CurrentUserContext.Provider value={user as UserInfo}>
      <div ref={scroll} tabIndex={-1} data-transcript="">
        <p data-quotable-message-id={message.id} data-quotable-author={bot.title}>
          Wait 30 days
        </p>
        <p data-quotable-message-id={pendingId}>I am still sending</p>
      </div>
      <ChannelQuoteScope
        active={active && !chat.readOnly}
        teamId={chat.teamId ?? ''}
        userId={user.id}
        sessionId={chat.sessionId}
        detail={chat}
        agents={agents}
        externalDirect={externalDirect}
        rootRef={scroll}
        composer={composer}
        onQuote={() => {}}
        insertIntoDraft={prompt.actions?.insert}
      />
      <div ref={setComposer}>
        <Composer
          readOnly={chat.readOnly}
          onSend={(text) => {
            sent.push(text)

            return true
          }}
          onStop={() => {}}
          pendingSeed={prompt.seed}
          onSeedConsumed={prompt.consumed}
        />
      </div>
    </CurrentUserContext.Provider>
  )
}

async function render(props: Parameters<typeof TestChat>[0] = {}) {
  root ??= createRoot(page)
  await act(async () => {
    root?.render(
      <QueryClientProvider client={queryClient}>
        <TestChat {...props} />
      </QueryClientProvider>,
    )
  })
}

const button = (label: string) =>
  [...document.querySelectorAll('button')].find(
    (node) => node.textContent?.trim() === label || node.getAttribute('aria-label') === label,
  )

const questionCard = () => document.querySelector<HTMLElement>('aside[data-quote-ignore]')

async function click(label: string) {
  const action = button(label)

  assert.ok(action, label)
  await act(async () => action.click())
}

async function select(id = message.id) {
  const node = page.querySelector(`[data-quotable-message-id="${id}"]`)!.firstChild!
  const range = document.createRange()

  range.selectNodeContents(node)
  Object.defineProperty(range, 'getBoundingClientRect', {
    value: () => ({ top: 120, bottom: 140, left: 160, width: 120, height: 20 }),
  })
  await act(async () => {
    const selection = window.getSelection()!

    selection.removeAllRanges()
    selection.addRange(range)
    document.dispatchEvent(new dom.MouseEvent('mouseup') as unknown as Event)
    await tick()
  })
}

async function typeQuestion(field: HTMLTextAreaElement) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!

    set.call(field, 'When?')
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}

async function submitQuestion(field: HTMLTextAreaElement) {
  await act(async () => {
    field.form!.dispatchEvent(
      new dom.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event,
    )
  })
  assert.ok(requests.at(-1))
}

async function ask() {
  await select()
  await click(askLabel)
  await act(async () => {
    await tick()
  })
  const field = document.querySelector('textarea')!

  assert.equal(document.activeElement, field)
  await typeQuestion(field)
  await submitQuestion(field)
}

const capabilityKey = () =>
  queryKeys.directExcerptQuestionAvailable('team', viewer.id, 'principal', bot.sessionId)

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  queryClient.clear()
  setStorageAccount(null)
  reads.length = 0
  rechecks.length = 0
  requests.length = 0
  cancellations.length = 0
  sent.length = 0
  supported = true
  recheckMatches = true
  readError = undefined
  waitForRecheck = undefined
})

test('a persisted excerpt in Principal has one question and only its answer goes to the draft', async () => {
  await render()
  const editor = page.querySelector<HTMLDivElement>('[contenteditable="true"][role="textbox"]')!
  const transcript = page.querySelector<HTMLElement>('[data-transcript]')!

  editor.textContent = 'A draft already in progress'
  await act(async () => {
    editor.dispatchEvent(new dom.InputEvent('input', { bubbles: true }) as unknown as Event)
  })
  transcript.scrollTop = 48
  await select(pendingId)
  assert.ok(button('Quote'))
  assert.equal(button(askLabel), undefined)
  await ask()
  assert.deepEqual(reads, [{ teamId: 'team', sessionId: 'principal', directBotId: bot.sessionId }])
  assert.deepEqual(requests[0].body, {
    ...reads[0],
    messageId: message.id,
    excerpt: 'Wait 30 days',
    question: 'When?',
    locale: 'en',
  })
  const form = questionCard()?.querySelector('form')

  assert.ok(form)
  await click('Collapse')
  assert.equal(form.hidden, true)
  assert.deepEqual(cancellations, [])
  await act(async () => editor.focus())
  await act(async () => requests[0].resolve(answer))
  assert.equal(document.activeElement, editor)
  assert.equal(editor.textContent, 'A draft already in progress')
  await click('Reopen')
  assert.equal(form.hidden, false)
  assert.equal(form.querySelector('textarea'), null)
  assert.equal(button('Ask'), undefined)
  await act(async () => {
    form.dispatchEvent(
      new dom.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event,
    )
  })
  assert.equal(requests.length, 1, 'a direct revision cannot enable follow-up questions')
  await click('Add to draft')
  await act(async () => {
    await tick()
  })
  assert.equal(editor.textContent, 'A draft already in progress After 30 days')
  assert.equal(document.activeElement, editor)
  assert.equal(transcript.scrollTop, 48)
  assert.deepEqual(sent, [])
  assert.deepEqual(rechecks, [
    {
      scope: reads[0],
      source: { messageId: message.id, revision: answer.revision },
    },
  ])
})

test('the action is absent on an older server and outside an eligible personal channel', async () => {
  supported = false
  await render()
  await select()
  assert.ok(button('Quote'))
  assert.equal(button(askLabel), undefined)
  assert.equal(reads.length, 1)
  supported = true
  for (const props of [
    { chat: { ...detail, group: true as const } },
    { chat: { ...detail, archivedAt: '2026-02-01T00:00:00Z' } },
    { chat: { ...detail, readOnly: true } },
    { chat: { ...detail, generalAccess: 'reply' as const } },
    { agents: [{ ...bot, ownerId: 'someone-else' }] },
    { agents: [{ ...bot, externalLinkId: 'external' }] },
    { agents: [] },
    { active: false },
    { externalDirect: true },
  ]) {
    await render(props)
    await select()
    assert.equal(button(askLabel), undefined)
    assert.equal(reads.length, 1)
  }
})

test('closing or changing the selection context during a request cancels it and ignores a late answer', async () => {
  await render()
  await ask()
  await act(async () => {
    questionCard()?.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }) as unknown as Event,
    )
  })
  assert.equal(questionCard(), null)
  assert.equal(document.activeElement, page.querySelector('[data-transcript]'))
  assert.deepEqual(cancellations, [requests[0].id])
  await act(async () => requests[0].resolve({ text: 'Old answer' }))

  const changes: Parameters<typeof TestChat>[0][] = [
    { chat: { ...detail, messages: [{ ...message, parts: [{ type: 'text', text: 'Changed' }] }] } },
    { chat: { ...detail, sessionId: 'different' } },
    { chat: { ...detail, teamId: 'another-team' } },
    { user: { ...viewer, id: 'another-viewer' } },
    { agents: [{ ...bot, sessionId: 'different-agent' }] },
    { chat: { ...detail, readOnly: true } },
    { active: false },
  ]

  for (const props of changes) {
    await render()
    await ask()
    const started = requests.at(-1)!

    await render(props)
    assert.equal(questionCard(), null)
    assert.equal(cancellations.at(-1), started.id)
    await act(async () => started.resolve({ text: 'Old answer' }))
    assert.doesNotMatch(document.body.textContent ?? '', /Old answer/)
  }

  await render()
  await ask()
  const started = requests.at(-1)!

  await click('Collapse')
  assert.ok(questionCard())
  supported = false
  await act(async () =>
    queryClient.invalidateQueries({
      queryKey: capabilityKey(),
    }),
  )
  assert.equal(questionCard(), null)
  assert.equal(cancellations.at(-1), started.id)
  await act(async () => started.resolve({ text: 'Old answer' }))
  assert.deepEqual(sent, [])
  assert.doesNotMatch(document.body.textContent ?? '', /Old answer/)
})

test('a changed source from the server prevents adding an answer even with a stale local message', async () => {
  await render()
  await ask()
  const editor = page.querySelector<HTMLDivElement>('[contenteditable="true"][role="textbox"]')!

  await act(async () => requests[0].resolve(answer))
  recheckMatches = false
  await click('Add to draft')
  await act(async () => {
    await tick()
  })
  assert.equal(questionCard(), null)
  assert.equal(editor.textContent, '')
  assert.deepEqual(sent, [])
})

test('transient read errors keep the question and answer available for retry', async () => {
  await render()
  await select()
  await click(askLabel)
  const field = document.querySelector('textarea')!

  await typeQuestion(field)
  readError = new Error('Connection failed')
  await act(async () => queryClient.invalidateQueries({ queryKey: capabilityKey() }))
  assert.equal(document.querySelector('textarea'), field)
  assert.equal(field.value, 'When?')
  await submitQuestion(field)
  await act(async () => requests[0].resolve(answer))
  await click('Add to draft')
  assert.ok(questionCard())
  const editor = page.querySelector<HTMLDivElement>('[contenteditable="true"][role="textbox"]')!

  assert.equal(editor.textContent, '')
  readError = undefined
  await click('Add to draft')
  await act(async () => {
    await tick()
  })
  assert.equal(editor.textContent, answer.text)
  assert.deepEqual(sent, [])
})

test('a direct answer needs a source revision before it can enter the draft', async () => {
  await render()
  await ask()
  await act(async () => requests[0].resolve({ text: answer.text }))
  await click('Add to draft')
  const editor = page.querySelector<HTMLDivElement>('[contenteditable="true"][role="textbox"]')!

  assert.equal(editor.textContent, '')
  assert.deepEqual(rechecks, [])
})

test('a late source check cannot add an answer after opening another conversation', async () => {
  let allow: (current: boolean) => void = () => {}

  waitForRecheck = new Promise((resolve) => {
    allow = resolve
  })
  await render()
  await ask()
  await act(async () => requests[0].resolve(answer))
  await click('Add to draft')
  assert.equal(rechecks.length, 1)
  await render({ chat: { ...detail, sessionId: 'different' } })
  await act(async () => {
    allow(true)
    await tick()
  })
  const editor = page.querySelector<HTMLDivElement>('[contenteditable="true"][role="textbox"]')!

  assert.equal(editor.textContent, '')
  assert.deepEqual(sent, [])
})
