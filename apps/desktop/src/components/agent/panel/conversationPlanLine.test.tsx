import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { CurrentUserContext } from '../../../hooks/useCurrentUser'

import { startAutonomousTurn } from './autonomousTurn'

import type {
  BrowserLiveRequest,
  BrowserLiveTab,
} from '../../../../shared/mexerica/browser-profiles'
import type { UserInfo } from '../../../types'
import type { Message, Tab } from './model'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
}
for (const [key, value] of Object.entries(browser)) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

let browserLive: Window['api']['browserLive'] | undefined

Object.defineProperty(window, 'api', {
  configurable: true,
  value: new Proxy(
    {},
    {
      get: (_, key) =>
        key === 'browserLive'
          ? browserLive
          : key === 'onBrowserLiveChanged'
            ? () => () => {}
            : async () => ({ groups: [] }),
    },
  ),
})

const { createRoot } = await import('react-dom/client')
const { ConversationMessageList } = await import('./conversationMessageList')
const roots = new Map<Element, { root: ReturnType<typeof createRoot>; client: QueryClient }>()

afterEach(async () => {
  await act(async () => roots.forEach(({ root }) => root.unmount()))
  roots.clear()
  browserLive = undefined
  document.body.innerHTML = ''
})

const plan = (statuses: string[]) => ({
  type: 'tool' as const,
  toolCallId: `plan-${statuses.join('')}`,
  toolName: 'TodoWrite',
  state: 'output-available' as const,
  input: { todos: statuses.map((status, i) => ({ content: `Passo ${String(i + 1)}`, status })) },
  output: 'ok',
})

const messages: Message[] = [
  { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Faça o relatório' }] },
  { id: 'a1', role: 'assistant', parts: [plan(['pending', 'pending'])] },
  {
    id: 'a2',
    role: 'assistant',
    parts: [plan(['completed', 'in_progress']), { type: 'text', text: 'Pronto.' }],
  },
  { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'Obrigado' }] },
  { id: 'a3', role: 'assistant', parts: [{ type: 'text', text: 'De nada.' }] },
]

async function render(
  running: boolean,
  list: Message[],
  sessionId = 's1',
  autonomous = false,
  flags: Partial<Pick<Tab, 'readOnly' | 'foreign' | 'unsaved' | 'error'>> & {
    disconnected?: boolean
  } = {},
  container = document.createElement('div'),
) {
  let tab = {
    id: sessionId,
    sessionId,
    title: 'Relatório',
    messages: list,
    streaming: running,
    connected: true,
    streamId: autonomous
      ? 'stream-for-autonomous-turn'
      : running
        ? (list.at(-1)?.id ?? null)
        : null,
    streamStartedAt: null,
    error: null,
    credentialAccess: {},
    readOnly: true,
    ...flags,
    runtimeState: {
      schemaVersion: 2,
      state: flags.disconnected ? 'disconnected' : running ? 'active' : 'idle',
      phase: running ? 'model' : 'idle',
      epoch: 'e',
      providerEpoch: 'p',
    },
  } as unknown as Tab
  const reply = list.at(-1)

  if (autonomous && reply) {
    tab = startAutonomousTurn({ ...tab, messages: list.slice(0, -1) }, tab.streamId ?? '', reply.id)
    tab.messages = tab.messages.map((message) =>
      message.id === reply.id ? { ...message, parts: reply.parts } : message,
    )
  }
  const previous = roots.get(container)
  const root = previous?.root ?? createRoot(container)
  const client =
    previous?.client ?? new QueryClient({ defaultOptions: { queries: { retry: false } } })

  if (!previous) {
    document.body.append(container)
    roots.set(container, { root, client })
  }
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(
          CurrentUserContext.Provider,
          { value: flags.readOnly === false ? ({ id: 'owner' } as UserInfo) : null },
          createElement(ConversationMessageList, {
            tab,
            visible: true,
            teamId: 'team-1',
            lastMsg: list.at(-1),
            now: 0,
            statusLabel: null,
            hasEarlier: false,
            captureEarlierAnchor: () => {},
            isTeamAdmin: false,
            onRequestFeedbackComment: () => {},
          }),
        ),
      ),
    ),
  )

  return container
}

test('a finished turn shows its last checklist once, under its last answer only', async () => {
  const container = await render(false, messages)
  const lines = [...container.querySelectorAll('[data-message-id]')]
    .filter((node) => node.textContent?.includes('1 of 2 steps done'))
    .map((node) => node.getAttribute('data-message-id'))

  assert.deepEqual(lines, ['a2'])
  assert.equal(container.textContent?.includes('2 steps planned'), false)
})

test('the turn that is still running has no line yet, and a turn without a list never has one', async () => {
  const running = await render(true, messages.slice(0, 3))

  assert.equal(running.textContent?.includes('steps done'), false)
  const noPlan = await render(false, messages.slice(3))

  assert.equal(noPlan.textContent?.includes('step'), false)
})

test('browser summaries remain in the replies that navigated, even when a later reply arrives', async () => {
  const browserPart = (id: string, managed = false): Message['parts'][number] => ({
    type: 'tool',
    toolCallId: `nuphos-${id}`,
    toolName: 'local_browser',
    state: 'output-available',
    input: { action: 'open', ...(managed ? { mode: 'managed' } : {}) },
    output: managed ? { mode: 'managed', finished: true, domain: 'example.org' } : { ok: true },
  })
  const list: Message[] = [
    messages[0],
    { id: 'browser-a', role: 'assistant', parts: [browserPart('a')] },
    messages[2],
    messages[3],
    { id: 'browser-b', role: 'assistant', parts: [browserPart('b', true)] },
    messages[4],
  ]
  const container = await render(false, list)
  const summaries = [...container.querySelectorAll('[data-message-id]')]
    .filter((node) => node.textContent?.includes('Agent browserCompleted'))
    .map((node) => node.getAttribute('data-message-id'))

  assert.deepEqual(summaries, ['browser-a', 'browser-b'])
})

test('two open conversations keep their browser cards on their own active reply', async () => {
  const prompt: Message = {
    id: 'question',
    role: 'user',
    parts: [{ type: 'text', text: 'Read a page' }],
  }
  const reply = (domain: string, id = 'active-reply'): Message => ({
    id,
    role: 'assistant',
    parts: [
      {
        type: 'tool',
        toolCallId: `nuphos-${id}`,
        toolName: 'local_browser',
        state: 'output-available',
        input: { action: 'open', mode: 'managed' },
        output: { mode: 'managed', finished: true, domain, tab: 1 },
      },
    ],
  })
  const a = await render(
    true,
    [reply('old-a.example', 'old-reply'), prompt, reply('first.example')],
    'first',
  )
  const b = await render(
    true,
    [reply('old-b.example', 'old-reply'), prompt, reply('second.example')],
    'second',
    true,
  )

  for (const [view, own, other] of [
    [a, 'first.example', 'second.example'],
    [b, 'second.example', 'first.example'],
  ] as const) {
    assert.ok(view.querySelector('[data-message-id="active-reply"]')?.textContent?.includes(own))
    assert.ok(!view.querySelector('[data-message-id="old-reply"]')?.textContent?.includes(own))
    assert.ok(!view.textContent?.includes(other))
    assert.ok(!view.textContent?.includes('Take over'))
  }
})

test('an older server keeps its unbound local controls outside the reply after the run', async () => {
  const calls: BrowserLiveRequest[] = []
  const page: BrowserLiveTab = {
    id: 41,
    dockTab: 'old-tab',
    origin: 'https://example.org',
    profile: 'Test browser',
    paused: false,
    step: 'open',
  }
  const legacy: Message = {
    id: 'legacy',
    role: 'assistant',
    parts: [
      {
        type: 'tool',
        toolName: 'local_browser',
        toolCallId: 'nuphos-legacy',
        state: 'output-available',
        input: { action: 'open', url: 'https://example.org' },
        output: [{ type: 'text', text: 'The page opened.' }],
      },
    ],
  }
  let tabs = [page]

  browserLive = async (request) => {
    calls.push(request)
    if (request.action === 'pause') tabs = [{ ...page, paused: true }]
    if (request.action === 'resume') tabs = [page]
    if (request.action === 'stop') tabs = []

    return { tabs }
  }
  const view = await render(false, [messages[0], legacy], 'old-work', false, { readOnly: false })
  const scope = { team: 'team-1', session: 'old-work', legacyOnly: true }
  const button = (label: string) =>
    [...view.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === label || item.getAttribute('aria-label') === label,
    )

  assert.deepEqual(calls, [{ ...scope, action: 'list' }])
  assert.ok(!view.querySelector('[data-message-id="legacy"]')?.textContent?.includes('Take over'))
  for (const [label, action] of [
    ['Take over', 'pause'],
    ['Hand back to the Agent', 'resume'],
    ['Close tab', 'stop'],
  ] as const) {
    const current = button(label)

    assert.ok(current, label)
    await act(async () => current.click())
    assert.deepEqual(calls.at(-1), { ...scope, id: page.id, action })
  }
  assert.equal(button('Take over'), undefined)

  for (const flags of [{}, { foreign: true }, { unsaved: true }]) {
    const count = calls.length

    await render(false, [messages[0], legacy], 'not-own-work', false, {
      readOnly: !Object.keys(flags).length,
      ...flags,
    })
    assert.equal(calls.length, count)
  }

  const newStep = (state: 'input-available' | 'output-error', mode?: 'local'): Message => ({
    id: 'new-step',
    role: 'assistant',
    parts: [
      {
        type: 'tool',
        toolName: 'local_browser',
        toolCallId: 'nuphos-step',
        state,
        input: { action: 'navigate', url: 'https://example.org', ...(mode ? { mode } : {}) },
        ...(state === 'output-error' ? { errorText: 'Computer Use failed on the device.' } : {}),
      },
    ],
  })
  const prefix = [messages[0], legacy]

  for (const [list, running, options, paused] of [
    [[...prefix, newStep('output-error')], false, {}, true],
    [[...prefix, newStep('output-error', 'local')], false, {}, true],
    [[...prefix, newStep('input-available')], true, {}, false],
    [[...prefix, messages[3]], true, {}, true],
    [prefix, false, { error: 'Connection failed' }, true],
    [prefix, false, { disconnected: true }, true],
  ] as const) {
    tabs = [{ ...page, paused }]
    const count = calls.length
    const next = await render(running, [...list], 'old-work', false, {
      readOnly: false,
      ...options,
    })

    const control = [...next.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === (paused ? 'Hand back to the Agent' : 'Take over'),
    )

    assert.ok(control)
    assert.ok(!next.textContent?.includes('Live preview'))
    assert.deepEqual(
      calls.slice(count).filter((request) => request.legacyOnly),
      [{ ...scope, action: 'list' }],
    )
    await act(async () => control.click())
    assert.deepEqual(calls.at(-1), { ...scope, id: page.id, action: paused ? 'resume' : 'pause' })
  }

  const approval: Message = {
    id: 'approval',
    role: 'assistant',
    parts: [
      {
        type: 'tool',
        toolName: 'local_browser',
        toolCallId: 'nuphos-approval',
        state: 'approval-requested',
        input: { action: 'open' },
      },
    ],
  }
  const refused: Message = {
    id: 'refused',
    role: 'assistant',
    parts: [
      {
        type: 'tool',
        toolName: 'local_browser',
        toolCallId: 'nuphos-refused',
        state: 'output-available',
        input: { action: 'open' },
        output: { approved: false },
      },
    ],
  }
  const managed: Message = {
    id: 'managed',
    role: 'assistant',
    parts: [
      {
        type: 'tool',
        toolName: 'local_browser',
        toolCallId: 'nuphos-managed',
        state: 'output-available',
        input: { action: 'open', mode: 'managed' },
        output: { mode: 'managed', finished: true },
      },
    ],
  }

  for (const reply of [approval, refused, managed]) {
    const count = calls.length
    const next = await render(reply === approval, [messages[0], legacy, reply], reply.id, false, {
      readOnly: false,
    })

    assert.equal(calls.length, count)
    assert.ok(!next.textContent?.includes('Take over'))
  }

  tabs = [{ ...page, paused: true }]
  const held = await render(false, prefix, 'old-work', false, { readOnly: false })
  const count = calls.length
  const denied: Message = {
    id: approval.id,
    role: 'assistant',
    parts: [
      {
        type: 'tool',
        toolName: 'local_browser',
        toolCallId: 'nuphos-approval',
        state: 'output-error',
        input: { action: 'open' },
        approval: { id: 'nuphos-approval', approved: false },
        errorText: 'Not approved',
      },
    ],
  }

  for (const reply of [approval, denied]) {
    await render(
      reply === approval,
      [...prefix, reply],
      'old-work',
      false,
      { readOnly: false },
      held,
    )
    assert.equal(calls.length, count)
    assert.ok(!held.textContent?.includes('Live preview'))
    assert.ok(held.textContent?.includes('Hand back to the Agent'))
  }
  const handBack = [...held.querySelectorAll('button')].find(
    (item) => item.textContent?.trim() === 'Hand back to the Agent',
  )

  assert.ok(handBack)
  await act(async () => handBack.click())
  assert.deepEqual(calls.slice(count), [{ ...scope, id: page.id, action: 'resume' }])
})
