import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { Tab } from '../../components/agent/panel/model'
import type { UserInfo } from '../../types'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
// Nothing here waits on the backend: every bridge call stays pending.
Object.defineProperty(dom, 'api', {
  value: new Proxy(
    {},
    {
      get: (_, key) =>
        key === 'apiUrlSync' ? () => 'https://berga.test' : () => new Promise(() => {}),
    },
  ),
})
Object.defineProperty(globalThis, 'ResizeObserver', {
  configurable: true,
  value: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
})

const { Conversation } = await import('../../components/agent/panel/Conversation')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { useFirstTaskExample } = await import('./useFirstTaskExample')
const { reopenVisualGuide } = await import('./visualGuideStore')
const { createRoot } = await import('react-dom/client')

const chat = (extra: Partial<Tab>): Tab =>
  ({
    id: 'tab',
    sessionId: 'session',
    title: 'Chat',
    messages: [
      { id: 'ask', role: 'user', createdAt: 1, parts: [{ type: 'text', text: 'Bom dia' }] },
      {
        id: 'answer',
        role: 'assistant',
        createdAt: 2,
        parts: [{ type: 'text', text: 'Bom dia! Já organizei o dia.' }],
      },
    ],
    streaming: false,
    connected: false,
    streamId: null,
    streamStartedAt: null,
    error: null,
    credentialAccess: { mode: 'all' },
    agentRuntime: 'claude-code',
    ...extra,
  }) as unknown as Tab

async function render(tab: Tab) {
  const host = document.createElement('div')
  const root = createRoot(host)

  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(Conversation, { tab, teamId: 'team' }),
      ),
    ),
  )
  const html = host.innerHTML

  await act(async () => root.unmount())

  return html
}

const headers = (html: string) => html.match(/data-berga-speech="[^"]*"/g) ?? []

test("in Berga's chat its reply carries its face with the engine's badge and its name", async () => {
  const html = await render(chat({ berga: true }))

  assert.deepEqual(headers(html), ['data-berga-speech=""'])
  assert.match(html, />Berga</)
  assert.match(html, /data-runtime-badge/)
  assert.match(html, /mexeriquinhas\/berga\//)
})

test("while Berga answers, the line under the chat is Berga's typing line", async () => {
  const html = await render(
    chat({
      berga: true,
      streaming: true,
      messages: [{ id: 'ask', role: 'user', createdAt: 1, parts: [{ type: 'text', text: 'Oi' }] }],
    }),
  )

  assert.deepEqual(headers(html), ['data-berga-speech="typing"'])
  assert.match(html, />Berga</)
  assert.match(html, /data-runtime-badge/)
})

test("a Bot's own conversation is unchanged", async () => {
  const html = await render(chat({}))

  assert.deepEqual(headers(html), [])
  assert.doesNotMatch(html, />Berga</)
})

test('the Desktop pilot waits for the optional visual guide on each account and team', async () => {
  const host = document.createElement('div')
  const composer = document.createElement('div')
  const root = createRoot(host)
  const client = new QueryClient()
  const initial = chat({ berga: true, messages: [] })
  const initialProps = { tab: initial, teamId: 'team', userId: 'user', visible: true }

  function Screen({ tab, teamId, userId, visible }: typeof initialProps) {
    const firstTask = useFirstTaskExample(tab, teamId, userId, visible)

    return createElement(
      CurrentUserContext.Provider,
      { value: { id: userId } as UserInfo },
      createElement(Conversation, {
        tab,
        teamId,
        visible,
        composer,
        firstTaskDraft: firstTask ? null : undefined,
      }),
    )
  }

  const renderScreen = async (patch: Partial<typeof initialProps> = {}) =>
    act(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(Screen, { ...initialProps, ...patch }),
        ),
      ),
    )
  const offer = () => host.querySelector('[data-berga-first-task]')
  const guide = () => host.querySelector('[data-berga-visual-guide]')
  const click = async (label: string) => {
    const button = [...host.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === label,
    )

    assert.ok(button, label)
    await act(() => button.click())
  }
  const flag = process.env.VITE_BERGA_FIRST_TASK_EXAMPLE

  try {
    delete process.env.VITE_BERGA_FIRST_TASK_EXAMPLE
    await renderScreen()
    assert.ok(guide())
    await click('Skip guide')
    assert.equal(offer(), null, 'the default build keeps the welcome after the guide')

    process.env.VITE_BERGA_FIRST_TASK_EXAMPLE = '1'
    await renderScreen()
    assert.ok(offer())
    assert.equal(guide(), null)
    await act(() => reopenVisualGuide('team', 'user'))
    assert.ok(guide())
    assert.equal(offer(), null)
    await click('Next')
    await click('Next')
    await click('Next')
    await click('Done')
    assert.ok(offer())
    assert.equal(guide(), null)
    await renderScreen({ teamId: 'other-team' })
    assert.ok(guide())
    assert.equal(offer(), null)
    await renderScreen({ userId: 'other-user' })
    assert.ok(guide())
    assert.equal(offer(), null)
    for (const patch of [
      { readOnly: true },
      { foreign: true },
      { streaming: true },
      { runtimeState: { state: 'active' } as const },
      { error: 'Transport failed' },
      { agentSetupRequired: { message: 'Connect an AI.' } },
      { messages: chat({}).messages },
    ]) {
      await renderScreen({ tab: { ...initial, ...patch } })
      assert.equal(offer(), null)
    }
    await renderScreen({ visible: false })
    assert.equal(offer(), null)
    await renderScreen()
    assert.ok(offer(), 'returning to the empty, available chat restores the offer')
  } finally {
    if (flag === undefined) delete process.env.VITE_BERGA_FIRST_TASK_EXAMPLE
    else process.env.VITE_BERGA_FIRST_TASK_EXAMPLE = flag
    await act(() => root.unmount())
    client.clear()
  }
})
