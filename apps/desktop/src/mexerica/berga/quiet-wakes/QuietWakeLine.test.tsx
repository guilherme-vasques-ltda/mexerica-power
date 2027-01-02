import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Message, Tab } from '../../../components/agent/panel/model'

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
Object.defineProperty(window, 'api', {
  configurable: true,
  value: new Proxy({}, { get: () => async () => ({ groups: [] }) }),
})

const { createRoot } = await import('react-dom/client')
const { ConversationMessageList } =
  await import('../../../components/agent/panel/conversationMessageList')
const { setQuietWakes } = await import('./preference')
const { setActivityFindQuery } = await import('../../activity-detail/find')

const wake = (id: string, text: string, bergaWake: 'quiet' | 'tell'): Message => ({
  id,
  role: 'user',
  createdAt: 1,
  parts: [{ type: 'text', text }],
  metadata: {
    version: 1,
    sender: { type: 'system', id: 'berga', displayName: 'Berga' },
    source: 'agent.resource',
    sentAt: '2027-01-02T12:00:00.000Z',
    bergaWake,
  },
})
const reply = (id: string, ...parts: Message['parts']): Message => ({
  id,
  role: 'assistant',
  createdAt: 1,
  parts,
})
const silent = (n: number) =>
  reply(
    `a${n}`,
    {
      type: 'tool',
      toolCallId: `read-${n}`,
      toolName: 'Read',
      input: {},
      output: 'ok',
      state: 'output-available',
    },
    { type: 'text', text: '(no response)' },
    ...(n === 1
      ? [
          {
            type: 'memory-provenance' as const,
            id: 'm1',
            sessionId: 's1',
            personalIds: ['one'],
            teamIds: [],
            fetchedIds: [],
            fetchedCount: 0,
            createdAt: '2027-01-02T12:00:00.000Z',
          },
        ]
      : []),
  )
const messages = [
  ...[1, 2, 3].flatMap((n) => [wake(`w${n}`, `Internal wake ${n}`, 'quiet'), silent(n)]),
  wake('w4', 'Internal wake 4', 'tell'),
  reply('a4', { type: 'text', text: 'Your report is ready.' }),
]
const noop = () => {}
let unmount = noop

async function draw(list = messages) {
  const container = document.createElement('div')

  document.body.append(container)
  const root = createRoot(container)
  const tab = {
    id: 't1',
    sessionId: 's1',
    title: 'Berga',
    messages: list,
    streaming: false,
    error: null,
    credentialAccess: {},
  } as unknown as Tab

  unmount = () => act(() => root.unmount())
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
        createElement(ConversationMessageList, {
          tab,
          teamId: 'team-1',
          lastMsg: list.at(-1),
          now: 0,
          statusLabel: null,
          hasEarlier: false,
          captureEarlierAnchor: noop,
          isTeamAdmin: true,
          onRequestFeedbackComment: noop,
          onWaitingCardDrawn: noop,
        }),
      ),
    ),
  )

  return container
}

const toggles = (container: Element) => [...container.querySelectorAll('[data-chat-fold-toggle]')]
const all = [1, 2, 3, 4].map((n) => `Internal wake ${n}`)

afterEach(() => {
  unmount()
  document.body.innerHTML = ''
  setQuietWakes(true)
  setActivityFindQuery('')
})

test('a run of wakes draws one expandable line and the explicit update below it', async () => {
  const container = await draw()

  assert.deepEqual(
    toggles(container).map((toggle) => toggle.textContent),
    ['Berga in the background · 4'],
  )
  assert.ok(container.textContent!.includes('Your report is ready.'))
  for (const hidden of all) assert.ok(!container.textContent!.includes(hidden), hidden)
  // A search or a jump still finds where each folded message is.
  assert.ok(container.querySelector('[data-chat-fold-anchor][data-message-id="a2"]'))
})

test('a wake with a browser card stays visible while a neighboring silent wake folds', async () => {
  const container = await draw([
    wake('browser-wake', 'Browser wake', 'quiet'),
    reply(
      'browser-reply',
      {
        type: 'tool',
        toolCallId: 'nuphos-browser',
        toolName: 'local_browser',
        input: { action: 'open', mode: 'managed' },
        output: { mode: 'managed', finished: true, domain: 'example.org', tab: 1 },
        state: 'output-available',
      },
      { type: 'text', text: 'The page is ready.' },
    ),
    wake('w1', 'Internal wake 1', 'quiet'),
    silent(1),
  ])

  assert.deepEqual(
    toggles(container)
      .map((toggle) => toggle.textContent)
      .filter((text) => text?.startsWith('Berga in the background')),
    ['Berga in the background'],
  )
  assert.ok(container.querySelector('[data-chat-fold-anchor][data-message-id="a1"]'))
  assert.ok(
    container
      .querySelector('[data-message-id="browser-wake"]')
      ?.textContent?.includes('Browser wake'),
  )
  const browserReply = container.querySelector('[data-message-id="browser-reply"]')
  const summary = [...(browserReply?.querySelectorAll('button') ?? [])].find((button) =>
    button.textContent?.includes('Agent browser'),
  )

  assert.ok(summary)
  await act(async () => summary.click())
  assert.ok(browserReply?.textContent?.includes('example.org'))
})

test('opening the line shows every wake and reply in full', async () => {
  const container = await draw()

  const memory = () => container.querySelector('[data-chat-fold] .lucide-brain')

  assert.equal(memory(), null)
  await act(async () => (toggles(container)[0] as HTMLButtonElement).click())
  assert.ok(memory()?.parentElement?.textContent?.includes('memory'))
  for (const shown of all) assert.ok(container.textContent!.includes(shown), shown)
  for (const n of [1, 2, 3])
    assert.ok(container.querySelector(`[data-chat-fold] div[data-message-id="a${n}"]`), `a${n}`)
})

test('with the setting off, or while searching, everything shows', async () => {
  const container = await draw()

  for (const turnOff of [() => setQuietWakes(false), () => setActivityFindQuery('wake')]) {
    await act(async () => turnOff())
    assert.ok(!container.textContent!.includes('Berga in the background'))
    for (const shown of all) assert.ok(container.textContent!.includes(shown), shown)
    await act(async () => {
      setQuietWakes(true)
      setActivityFindQuery('')
    })
    assert.ok(container.textContent!.includes('Berga in the background · 4'))
  }
})
