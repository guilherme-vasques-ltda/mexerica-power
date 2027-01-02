import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, Fragment } from 'react'

import type { AgentPersistedMessage } from '../../api'
import type { RuntimeExecution } from '../../lib/runtimeExecution'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
  // The locale is read once at load, so pick Portuguese before the first import.
  localStorage: { getItem: () => 'pt-BR', setItem: () => {} },
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { useBotChatFailure } = await import('./useBotChatFailure')
const { unansweredPost } = await import('./unansweredPost')
const { failedReplyNotice } = await import('../../components/channels/botPresenceRuntime')
const { ChatRowStatus } = await import('../../components/sidebar/ChatRowStatus')

const post = (id: string, sender: 'user' | 'agent', senderId: string, text: string) =>
  ({
    id,
    role: sender === 'user' ? 'user' : 'assistant',
    parts: [{ type: 'text', text }],
    metadata: {
      version: 1,
      sender: { type: sender, id: senderId, displayName: senderId },
      source: 'nuphos',
      sentAt: '2026-12-11T12:00:00Z',
    },
  }) as unknown as AgentPersistedMessage

const failed = (message: string): RuntimeExecution => ({
  state: 'idle',
  schemaVersion: 2,
  phase: 'failed',
  label: 'Request failed',
  lastOutcome: { error: { code: -32603, message } },
})
const working: RuntimeExecution = { state: 'active', schemaVersion: 2, phase: 'working' }
const asked = post('m1', 'user', 'me', 'funciona bem?')

function mount() {
  const container = dom.document.createElement('div')
  const sent: string[] = []

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  function Chat(props: {
    state?: RuntimeExecution
    messages: AgentPersistedMessage[]
    readOnly?: boolean
    stored?: AgentPersistedMessage[]
    loaded?: boolean
  }) {
    const rows = useBotChatFailure(
      props.state,
      props.messages,
      'me',
      props.readOnly ? undefined : (text) => sent.push(text),
      props.stored,
      props.loaded,
    )

    return createElement(
      Fragment,
      null,
      rows.map((row) => createElement(Fragment, { key: row.key }, row.node)),
    )
  }

  return {
    container,
    sent,
    render: (props: Parameters<typeof Chat>[0]) =>
      act(() => root.render(createElement(Chat, props))),
    retry: () =>
      [...container.querySelectorAll('button')].find((b) => b.textContent === 'Tentar de novo'),
  }
}

test('a message the Bot could not answer says why in the chat, in the language of the app', async () => {
  const chat = mount()

  await chat.render({
    state: failed('Internal error: Could not validate the effective OpenCode configuration.'),
    messages: [asked],
  })
  assert.match(chat.container.textContent, /O aplicativo no computador do Agente está antigo/)
  assert.doesNotMatch(chat.container.textContent, /Request failed|JSON-RPC|OpenCode configuration/)

  await chat.render({
    state: failed('404 No endpoints found that support tool use'),
    messages: [asked],
  })
  assert.match(
    chat.container.textContent,
    /Este modelo não aceita ferramentas\. Escolha outro modelo\./,
  )

  await chat.render({ state: { state: 'disconnected' }, messages: [asked] })
  assert.match(chat.container.textContent, /O computador do Agente está desligado/)
})

test('Try again sends the same message once more', async () => {
  const chat = mount()

  await chat.render({ state: failed('boom'), messages: [asked] })
  assert.ok(chat.retry(), 'the line offers Try again')
  await act(async () => {
    chat.retry()!.dispatchEvent(new dom.MouseEvent('click', { bubbles: true }) as unknown as Event)
  })
  assert.deepEqual(chat.sent, ['funciona bem?'])
})

test('a message that waits for memory says so, with no Try again that would send it twice', async () => {
  const chat = mount()
  const message = '**No free memory**\nThis computer has no memory for one more conversation now.'
  const state: RuntimeExecution = {
    ...failed(message),
    lastOutcome: {
      error: {
        code: -32603,
        message,
        data: { kind: 'too_many_prompts', reason: 'machine_memory_full' },
      },
    },
  }

  await chat.render({ state, messages: [asked] })
  assert.match(chat.container.textContent, /sem memória livre agora.*começam sozinhas/u)
  assert.equal(chat.retry(), undefined)

  // One sent while the first waits is behind it, and waits too.
  await chat.render({ state, messages: [asked, post('m2', 'user', 'me', 'e agora?')] })
  assert.match(chat.container.textContent, /sem memória livre agora/u)
  assert.equal(failedReplyNotice(state, true), undefined)
})

test('the line stands only under the message that failed', async () => {
  const chat = mount()

  // The Bot answered, or it rests: nothing to say.
  await chat.render({ state: failed('boom'), messages: [asked, post('m2', 'agent', 'bot', 'sim')] })
  assert.equal(chat.container.textContent, '')
  await chat.render({
    state: { state: 'idle', schemaVersion: 2, phase: 'idle' },
    messages: [asked],
  })
  assert.equal(chat.container.textContent, '')

  // A message sent after the failure has not failed: the run still reports the earlier one.
  await chat.render({ state: failed('boom'), messages: [asked] })
  assert.notEqual(chat.container.textContent, '')
  const again = post('m3', 'user', 'me', 'funciona bem?')

  await chat.render({ state: failed('boom'), messages: [asked, again] })
  assert.equal(chat.container.textContent, '')
  // It ran and failed again: the line moves under the new message.
  await chat.render({ state: working, messages: [asked, again] })
  await chat.render({ state: failed('boom'), messages: [asked, again] })
  assert.notEqual(chat.container.textContent, '')
})

test('a chat opened again with a message on its way does not say that one failed', async () => {
  const chat = mount()
  const again = post('m3', 'user', 'me', 'segue o contrato')

  await chat.render({ state: failed('boom'), messages: [asked, again], stored: [asked] })
  assert.equal(chat.container.textContent, '')
  await chat.render({ state: failed('boom'), messages: [asked, again], stored: [asked, again] })
  assert.equal(chat.container.textContent, '')
})

test('a chat opened before its messages are read still says why the last one failed', async () => {
  const chat = mount()

  await chat.render({ state: failed('boom'), messages: [], loaded: false })
  assert.equal(chat.container.textContent, '')
  await chat.render({ state: failed('boom'), messages: [asked] })
  assert.ok(chat.retry(), 'the line offers Try again')
})

test("Try again is offered only for the viewer's own text, where they may post", async () => {
  const chat = mount()

  await chat.render({ state: failed('boom'), messages: [post('m1', 'user', 'other', 'oi')] })
  assert.notEqual(chat.container.textContent, '')
  assert.equal(chat.retry(), undefined)
  await chat.render({ state: failed('boom'), messages: [asked], readOnly: true })
  assert.equal(chat.retry(), undefined)
  assert.equal(unansweredPost([post('m1', 'agent', 'bot', 'oi')], 'me'), undefined)
})

test('the alert in the chat list says the reason in the language of the app', async () => {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(createElement(ChatRowStatus, { runtimeState: failed('401 Unauthorized') })),
  )
  const alert = container.querySelector('span[title]')

  assert.equal(
    alert?.getAttribute('title'),
    'A chave ou o provedor não foi aceito. Confira a chave nas configurações.',
  )
  assert.doesNotMatch(container.innerHTML, /Request failed/)
})

const NO_MODEL =
  '**Internal Error** (code: -32603)\nInternal error: No model chosen: connect an AI or choose a model for this Bot before the first message.'

test('a new Bot whose introduction failed says why in its empty chat, with no Try again (MEP-559)', async () => {
  const chat = mount()

  await chat.render({ state: failed(NO_MODEL), messages: [] })
  assert.match(
    chat.container.textContent,
    /Nenhum modelo escolhido\. Conecte uma IA ou escolha um modelo para este Agente/,
  )
  assert.doesNotMatch(chat.container.textContent, /No model chosen|JSON-RPC|Request failed/)
  assert.equal(chat.retry(), undefined, 'nobody wrote a message to send again')

  // The Bot rests, or runs again: nothing to say.
  await chat.render({
    state: { state: 'idle', schemaVersion: 2, phase: 'idle' },
    messages: [],
  })
  assert.equal(chat.container.textContent, '')
  await chat.render({ state: working, messages: [] })
  assert.equal(chat.container.textContent, '')
})

test('a chat that already has the Bot’s words keeps its old rule: nothing under the Bot’s own message', async () => {
  const chat = mount()

  await chat.render({ state: failed(NO_MODEL), messages: [post('m1', 'agent', 'bot', 'Oi!')] })
  assert.equal(chat.container.textContent, '')
})
