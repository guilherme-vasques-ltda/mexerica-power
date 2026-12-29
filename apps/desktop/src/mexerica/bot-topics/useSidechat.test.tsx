import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ModelChoice } from './sidechat'

const toasts: string[] = []
/** What the person reads under an error the server gave no code for; without it the app shows none. */
const reasons: (string | undefined)[] = []
const announced: string[] = []
let models: ModelChoice[] = []
let dialog: {
  ask?: { reason: string }
  onStart: (options: object) => void
  onClose: () => void
} | null = null

mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({
    data: [{ sessionId: 'bot-1', title: 'Ada Fictícia', isOwner: true, generalAccess: 'none' }],
  }),
}))
mock.module('../../components/ui/toast', () => ({
  toast: {
    apiError: (title: string, _error: unknown, opts?: { fallback?: string }) => {
      toasts.push(title)
      reasons.push(opts?.fallback)
    },
    error: (title: string) => toasts.push(title),
  },
}))
mock.module('../a11y/announce', () => ({ announce: (text: string) => announced.push(text) }))
mock.module('./topicModels', () => ({
  readTopicModels: async () => models,
  useModelPlaces: () => [],
}))
mock.module('./StartTopicDialog', () => ({
  StartTopicDialog: (props: NonNullable<typeof dialog>) => {
    dialog = props

    return createElement('i', { 'data-dialog': props.ask?.reason ?? 'plain' })
  },
}))

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

type Frame = { streamId: string; event: object }

const calls: unknown[][] = []
const listeners = new Set<(frame: Frame) => void>()
let capabilities: string[] = ['model']
let createAnswer: () => Promise<unknown> = async () => ({ sessionId: 'topic-new', title: '' })

Object.assign(dom, {
  api: {
    mexericaListBotTopics: async () => ({ topics: [], capabilities }),
    mexericaCreateBotTopic: (...args: unknown[]) => {
      calls.push(['create', ...args])

      return createAnswer()
    },
    agentStart: async (args: unknown) => {
      calls.push(['start', args])
    },
    onAgentEvent: (listener: (frame: Frame) => void) => {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    agentGetConversation: async () => null,
    agentListConversations: async () => ({ conversations: [], nextCursor: null }),
  },
})

const { useSidechat } = await import('./useSidechat')
const { queryClient } = await import('../../lib/query/client')
const { createRoot } = await import('react-dom/client')

type Sidechat = ReturnType<typeof useSidechat>

let latest: Sidechat
const opened: string[] = []
const restored: string[] = []

function keep(sidechat: Sidechat) {
  latest = sidechat
}

function Harness({ bot, channelId }: { bot?: string; channelId: string }) {
  const sidechat = useSidechat({
    teamId: 'equipe',
    bot,
    owned: true,
    channelId,
    onOpenSession: (sessionId) => opened.push(sessionId),
    restore: (text) => restored.push(text),
  })

  keep(sidechat)

  return createElement('div', null, sidechat.dialog)
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

async function mount(bot: string | undefined = 'bot-1') {
  const container = dom.document.createElement('div')

  dom.document.body.appendChild(container)
  const root = createRoot(container as unknown as HTMLElement)
  const render = (channelId = 'chat-1') =>
    act(async () => root.render(createElement(Harness, { bot, channelId })))

  await render()
  await settle()

  return { container, root, render }
}

const starts = () => calls.filter(([kind]) => kind === 'start')
const creates = () => calls.filter(([kind]) => kind === 'create')

/** Answers the first frame of the task's stream. */
async function frame(event: object) {
  const [, args] = starts().at(-1) as [string, { streamId: string }]

  await act(async () => {
    for (const listener of [...listeners]) listener({ streamId: args.streamId, event })
  })
}

/** Sends through the hook, letting its awaits run until it either settles or waits on a frame. */
async function send(text: string, filePaths: string[] = []): Promise<{ result: Promise<boolean> }> {
  let result: Promise<boolean> | undefined

  await act(async () => {
    result = latest.send(text, filePaths)
  })
  await settle()

  return { result: result! }
}

const opus55 = {
  runtimeId: 'claude-cloud',
  modelId: 'claude-opus-5-5',
  name: 'Claude Opus 5.5',
  place: 'Nuvem',
}
const opus55Laptop = { ...opus55, runtimeId: 'claude-laptop', place: 'Notebook' }

beforeEach(() => {
  queryClient.clear()
  calls.length = 0
  toasts.length = 0
  reasons.length = 0
  announced.length = 0
  opened.length = 0
  restored.length = 0
  listeners.clear()
  capabilities = ['model']
  models = []
  dialog = null
  createAnswer = async () => ({ sessionId: 'topic-new', title: '' })
})

test('only /sidechat in a Bot chat is claimed; anything else goes to the chat as before', async () => {
  const { root } = await mount()

  assert.equal(latest.claims('/sidechat faça X'), true)
  assert.equal(latest.claims('olá /sidechat'), false)
  assert.equal(latest.claims('/sidechats'), false)
  await act(() => root.unmount())
  const noBot = await mount('')

  assert.equal(latest.claims('/sidechat faça X'), false)
  await act(() => noBot.root.unmount())
})

test('without the server support the text stays in the composer and nothing is sent', async () => {
  capabilities = []
  const { root } = await mount()

  assert.equal(await (await send('/sidechat faça X')).result, false)
  assert.deepEqual(toasts, ['Side chats are not available for this Agent.'])
  assert.deepEqual(calls, [])
  await act(() => root.unmount())
})

test('the named model opens the topic and the task is its first message, with no model of its own', async () => {
  models = [opus55]
  const { root } = await mount()
  const { result } = await send('/sidechat rode com o Opus 5.5 uma análise fictícia')

  await settle()
  assert.deepEqual(creates(), [
    [
      'create',
      'equipe',
      'bot-1',
      { model: { runtimeId: 'claude-cloud', modelId: 'claude-opus-5-5' } },
    ],
  ])
  const [, args] = starts()[0] as [string, Record<string, unknown>]

  assert.equal(args.sessionId, 'topic-new')
  assert.equal(args.runtimeId, undefined)
  assert.equal(args.initialSessionConfig, undefined)
  assert.deepEqual((args.messages as { parts: unknown[] }[])[0].parts, [
    { type: 'text', text: 'rode com o Opus 5.5 uma análise fictícia' },
  ])
  await frame({ type: 'start' })
  assert.equal(await result, true)
  assert.deepEqual(opened, ['topic-new'])
  assert.deepEqual(announced, ['Side chat started'])
  assert.equal(listeners.size, 0, 'the listener closes after the first frame')
  await act(() => root.unmount())
})

test('the same model on two connections asks first and sends nothing until chosen', async () => {
  models = [opus55, opus55Laptop]
  const { container, root } = await mount()

  assert.equal(await (await send('/sidechat com o Opus 5.5 faça X')).result, true)
  assert.equal(container.querySelector('[data-dialog]')?.getAttribute('data-dialog'), 'ambiguous')
  assert.deepEqual(calls, [])
  await act(async () =>
    dialog!.onStart({ model: { runtimeId: 'claude-laptop', modelId: 'claude-opus-5-5' } }),
  )
  await settle()
  assert.deepEqual(creates(), [
    [
      'create',
      'equipe',
      'bot-1',
      { model: { runtimeId: 'claude-laptop', modelId: 'claude-opus-5-5' } },
    ],
  ])
  await frame({ type: 'start' })
  await settle()
  assert.deepEqual(opened, ['topic-new'])
  assert.equal(container.querySelector('[data-dialog]'), null)
  await act(() => root.unmount())
})

test('a refused model asks again and sends nothing', async () => {
  models = [opus55]
  createAnswer = async () => {
    throw new Error(
      `x __ATLAS_API_ERROR__${JSON.stringify({ message: 'no', code: 'model_unavailable' })}`,
    )
  }
  const { container, root } = await mount()

  assert.equal(await (await send('/sidechat com o Opus 5.5 faça X')).result, true)
  assert.equal(container.querySelector('[data-dialog]')?.getAttribute('data-dialog'), 'refused')
  assert.deepEqual(starts(), [])
  assert.deepEqual(opened, [])
  await act(async () => dialog!.onClose())
  assert.deepEqual(restored, ['/sidechat com o Opus 5.5 faça X'])
  await act(() => root.unmount())
})

const REFUSED = 'Could not send the job to the topic'
const UNSURE = 'Could not confirm that the job reached the topic'
const CHECK = 'Open the topic and check before sending it again, so the work is not done twice.'

test('a task that fails to start opens and announces nothing, and keeps the text', async () => {
  const { root } = await mount()
  const { result } = await send('/sidechat resuma a reunião fictícia')

  await settle()
  await frame({ type: 'error', error: 'boom' })
  assert.equal(await result, false, 'the composer keeps the text')
  assert.deepEqual(opened, [])
  assert.deepEqual(announced, [])
  assert.deepEqual(toasts, [UNSURE])
  assert.deepEqual(reasons, [CHECK])
  assert.equal(latest.busy, false)
  await act(() => root.unmount())
})

test('a send the app could not even make gives a plain reason, not the raw error', async () => {
  const { agentStart } = window.api

  window.api.agentStart = async () => {
    throw new Error("Error invoking remote method 'agent:start'")
  }
  try {
    const { root } = await mount()
    const { result } = await send('/sidechat resuma a reunião fictícia')

    assert.equal(await result, false, 'the composer keeps the text')
    assert.deepEqual(toasts, [REFUSED])
    assert.deepEqual(reasons, ['Your message was not sent'])
    await act(() => root.unmount())
  } finally {
    window.api.agentStart = agentStart
  }
})

test('a person who moved on while it was pending is not pulled into the topic', async () => {
  const { root, render } = await mount()
  const { result } = await send('/sidechat resuma a reunião fictícia')

  await settle()
  await render('chat-2')
  await frame({ type: 'start' })
  assert.equal(await result, true)
  assert.deepEqual(opened, [])
  assert.deepEqual(announced, [])
  await act(() => root.unmount())
})

const opening = [
  { type: 'sse', data: { type: 'atlas-turn-start', messages: [] } },
  { type: 'sse', data: { type: 'phase', phase: 'request-accepted' } },
]

test('the side chat is announced only once the model has been checked', async () => {
  const { root } = await mount()
  const { result } = await send('/sidechat resuma a reunião fictícia')

  await settle()
  for (const event of opening) await frame(event)
  await settle()
  assert.deepEqual(opened, [])
  assert.deepEqual(announced, [])
  assert.equal(latest.busy, true)
  await frame({ type: 'sse', data: { type: 'phase', phase: 'saving-turn' } })
  assert.equal(await result, true)
  assert.deepEqual(opened, ['topic-new'])
  assert.deepEqual(announced, ['Side chat started'])
  await act(() => root.unmount())
})

for (const [name, event, title, reason] of [
  [
    'the model is refused',
    { type: 'topic-send-refused', reason: 'model' },
    REFUSED,
    'The model for this topic is not available',
  ],
  [
    'Stop ends the check',
    { type: 'topic-send-refused', reason: 'stopped' },
    REFUSED,
    'Your message was not sent',
  ],
  [
    'the computer is offline and nothing was stored',
    { type: 'computer-wait-offer' },
    REFUSED,
    'Your message was not sent',
  ],
  [
    'the server answers with its own technical text',
    {
      type: 'error',
      error:
        'Agent chat request failed with unauthorized (HTTP 401 Unauthorized).\nfictício\ncontext=phase=run',
    },
    UNSURE,
    CHECK,
  ],
  [
    'the server says something the app knows how to translate',
    { type: 'error', error: 'Agent not found\ncontext=phase=run' },
    UNSURE,
    `${CHECK} The AI chosen for this job was not found where it runs. Choose another and try again.`,
  ],
  [
    'the AI needs a new sign-in',
    { type: 'agent-setup-required', message: 'Your runtime sign-in is no longer valid.' },
    UNSURE,
    `${CHECK} Sign in again on its computer, or switch this Agent to another AI.`,
  ],
  ['the Agent is busy', { type: 'runtime-not-ready' }, UNSURE, `${CHECK} The AI isn't ready yet`],
  ['the connection never says what happened', { type: 'chat-unconfirmed' }, UNSURE, CHECK],
  ['the send is cut short', { type: 'aborted' }, UNSURE, CHECK],
  ['the stream ends without saying', { type: 'end' }, UNSURE, CHECK],
] as const)
  test(`when ${name}, the text stays and nothing is announced`, async () => {
    const { root } = await mount()
    const { result } = await send('/sidechat resuma a reunião fictícia')

    await settle()
    for (const next of [...opening, event]) await frame(next)
    assert.equal(await result, false, 'the composer keeps the text')
    assert.deepEqual(opened, [])
    assert.deepEqual(announced, [])
    assert.deepEqual(toasts, [title])
    assert.deepEqual(reasons, [reason])
    assert.equal(listeners.size, 0)
    assert.equal(latest.busy, false)
    await act(() => root.unmount())
  })
