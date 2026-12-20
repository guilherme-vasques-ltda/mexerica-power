// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, setSystemTime, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

import type { ModelControl } from '../../components/agent/panel/ModelSelector'
import type { RuntimeInstance } from '../../types/runtime'
import type { LocalEngine } from '../engine/contract'
import type { ReactNode } from 'react'

const noop = () => 0
const dom = new Window({ url: 'https://composer.test/' })
const globals: Record<string, unknown> = {
  window: dom,
  Event: dom.Event,
  KeyboardEvent: dom.KeyboardEvent,
  MouseEvent: dom.MouseEvent,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) globals[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(globals))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const snapshot = 'claude-opus-4-5-20251101'
const runtime = {
  id: 'rt-direct',
  label: 'Anthropic',
  provider: 'opencode',
  kind: 'local',
  status: 'active',
  local: {
    deviceId: 'mac',
    ownerUserId: 'u',
    deviceLabel: 'Work laptop',
    signedIn: true,
    online: true,
  },
} satisfies RuntimeInstance
let engine: LocalEngine | null = null
const card = (over: Partial<LocalEngine['profiles'][number]> = {}) => ({
  instanceId: 'inst-a',
  primary: true as const,
  label: 'Anthropic',
  card: 'anthropic' as const,
  model: snapshot,
  kind: 'card' as const,
  ready: true,
  runtimeId: 'rt-direct',
  ...over,
})

mock.module('../engine/useEngineOffer', () => ({ useEngineOffer: () => ({ data: engine }) }))
mock.module('../../components/agent/panel/homeAnimation', () => ({
  AgentHomeAnimation: () => null,
  DelayedPanelReveal: ({ children }: { children: ReactNode }) => children,
}))
mock.module('../../hooks/useLocalRuntimeState', () => ({
  useLocalRuntimeState: () => ({ deviceId: 'mac', userId: 'u', agents: {} }),
}))
mock.module('../../hooks/useAgentUpdates', () => ({ useAgentUpdates: () => new Map() }))
mock.module('../../components/agent/panel/useVoiceDictation', () => ({
  useVoiceDictation: () => ({ available: false, phase: { kind: 'idle' }, start: noop }),
}))
Object.assign(window, {
  api: {
    attachmentDirectoryPaths: async () => [],
    localRuntimeRefreshModels: async () => true,
  },
})

const { createRoot } = await import('react-dom/client')
const { Composer } = await import('../../components/agent/panel/Composer')

function picker(over: Partial<ModelControl> = {}): ModelControl {
  return {
    runtimeId: 'rt-direct',
    open: false,
    setOpen: noop,
    refresh: noop,
    select: noop,
    loading: false,
    saving: false,
    slow: false,
    data: {
      status: 'ready',
      options: [
        {
          kind: 'model',
          id: 'model',
          name: 'Model',
          currentValue: snapshot,
          options: [
            { value: snapshot, name: 'Claude Opus 4.5' },
            { value: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
          ],
        },
      ],
    },
    ...over,
  }
}

async function mount(control: ModelControl, extra: { canStop?: boolean } = {}) {
  const send = mock(() => true)
  const stop = mock(noop)
  const opened: boolean[] = []
  const host = document.createElement('div')

  document.body.append(host)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const root = createRoot(host)

  function Home() {
    const [open, setOpen] = useState(false)

    return (
      <Composer
        runtimeControl={{ value: runtime, options: [runtime] }}
        onSend={send}
        onStop={stop}
        newChat
        {...extra}
        newConversationModelControl={{
          ...control,
          open,
          setOpen: (next) => {
            opened.push(next)
            setOpen(next)
          },
        }}
      />
    )
  }

  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Home />
      </QueryClientProvider>,
    ),
  )
  const editor = host.querySelector<HTMLElement>('[role=textbox]')

  assert.ok(editor)
  const type = async (text: string) =>
    act(async () => {
      editor.textContent = text
      editor.dispatchEvent(new Event('input', { bubbles: true }))
    })
  const enter = async () =>
    act(async () => {
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
  const sendButton = () =>
    host.querySelector<HTMLButtonElement>('button[aria-label^="Send"]') ?? undefined
  const close = async () => {
    await act(async () => root.unmount())
    client.clear()
    host.remove()
  }

  return { host, editor, type, enter, sendButton, send, stop, opened, close }
}

const before = new Date('2027-01-21T12:00:00Z')
const after = new Date('2027-01-22T00:00:00Z')

test('once retired on the direct card, Send and Enter wait, the draft stays and the reason is translated', async () => {
  engine = { build: 't', profiles: [card()] }
  setSystemTime(after)
  const view = await mount(picker())

  try {
    await view.type('Keep this draft')
    const button = view.sendButton()

    assert.ok(button?.disabled)
    assert.equal(
      button.getAttribute('aria-label'),
      'Send (Claude Opus 4.5 was retired from the Anthropic API.)',
    )
    await act(async () => button.click())
    await view.enter()
    assert.equal(view.send.mock.calls.length, 0)
    assert.equal(view.editor.textContent, 'Keep this draft')
    await view.type('Keep this draft, edited')
    assert.equal(view.editor.textContent, 'Keep this draft, edited')
    const choose = [...view.host.querySelectorAll('button')].find(
      (node) => node.textContent === 'Choose another model',
    )

    await act(async () => choose?.click())
    assert.deepEqual(view.opened, [true])
  } finally {
    await view.close()
    setSystemTime()
  }
})

test('stopping a running turn still works while sending waits', async () => {
  engine = { build: 't', profiles: [card()] }
  setSystemTime(after)
  const view = await mount(picker(), { canStop: true })

  try {
    await act(async () => view.host.querySelector<HTMLButtonElement>('[title=Stop]')?.click())
    assert.equal(view.stop.mock.calls.length, 1)
  } finally {
    await view.close()
    setSystemTime()
  }
})

test('before the cutoff the notice shows the date and sending goes on', async () => {
  engine = { build: 't', profiles: [card()] }
  setSystemTime(before)
  const view = await mount(picker())

  try {
    assert.ok(view.host.textContent?.includes('stops working on the Anthropic API on'))
    await view.type('Still allowed')
    assert.equal(view.sendButton()?.disabled, false)
    await act(async () => view.sendButton()?.click())
    assert.equal(view.send.mock.calls[0]?.[0], 'Still allowed')
  } finally {
    await view.close()
    setSystemTime()
  }
})

test('a gateway with the same model, or another model picked for the next reply, sends', async () => {
  const cases: [LocalEngine | null, ModelControl][] = [
    [{ build: 't', profiles: [card({ card: 'openrouter' })] }, picker()],
    [{ build: 't', profiles: [card({ card: 'other' })] }, picker()],
    [null, picker()],
    [
      { build: 't', profiles: [card()] },
      picker({ queued: [{ configId: 'model', value: 'claude-opus-5-5' }] }),
    ],
  ]

  setSystemTime(after)
  try {
    for (const [offer, control] of cases) {
      engine = offer
      const view = await mount(control)

      try {
        assert.ok(!view.host.textContent?.includes('was retired'))
        await view.type('Hello')
        await view.enter()
        assert.equal(view.send.mock.calls[0]?.[0], 'Hello', JSON.stringify(offer))
      } finally {
        await view.close()
      }
    }
  } finally {
    setSystemTime()
  }
})
