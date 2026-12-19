import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { LocalRuntimeState } from '../../api/device-types'
import type { RuntimeInstance } from '../../types/runtime'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  writable: true,
  value: dom.navigator,
})
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
  configurable: true,
  writable: true,
  value: true,
})

let localState: LocalRuntimeState | null = null
let instances: RuntimeInstance[] = []
let openBergaResult: () => Promise<string> = () => Promise.resolve('berga-chat-1')
const remembered: [string, string, string][] = []

void mock.module('../../hooks/useLocalRuntimeState', () => ({
  useLocalRuntimeState: () => localState,
}))
void mock.module('../../hooks/useRuntimeInstances', () => ({
  useRuntimeInstances: () => ({ instances, loading: false }),
}))
void mock.module('../../mexerica/connect-ai/state', () => ({
  useLegacyAiLinks: () => ({ data: [], isLoading: false }),
}))
void mock.module('../../mexerica/engine/useEngineEnabled', () => ({
  useEngineCapability: () => ({ available: false, checking: false }),
}))
void mock.module('../../mexerica/connect-ai/mexerica-ai-offer', () => ({
  useMexericaAiModels: () => ({ data: [] }),
}))
void mock.module('./setup/LocalAgentsStep', () => ({
  LocalAgentSetupCards: () => createElement('div', null, 'Local AI Cards'),
}))
void mock.module('../../mexerica/connect-ai/ConnectAiSection', () => ({
  ConnectAiSection: ({ onConnected }: { onConnected?: (id: string) => void }) =>
    createElement(
      'button',
      { type: 'button', onClick: () => onConnected?.('rt-custom') },
      'Mock connect key',
    ),
}))
void mock.module('./tour/claimComputer', () => ({
  resolveOwnTeam: () => Promise.resolve('team-1'),
}))
void mock.module('../../mexerica/berga/client', () => ({
  openBergaChat: () => openBergaResult(),
}))
void mock.module('../../mexerica/berga/shell', () => ({
  rememberBergaSession: (teamId: string, userId: string, sessionId: string) => {
    remembered.push([teamId, userId, sessionId])
  },
}))

const { WakeBergaStep } = await import('./WakeBergaStep')
const { createRoot } = await import('react-dom/client')

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })

beforeEach(() => {
  remembered.length = 0
  instances = []
  openBergaResult = () => Promise.resolve('berga-chat-1')
  localState = {
    userId: 'user-1',
    connection: 'online',
    instances: [],
    agents: {
      'claude-code': { cli: { installed: false } },
      codex: { cli: { installed: false } },
    },
  } as unknown as LocalRuntimeState
  dom.document.body.innerHTML = ''
})

async function render(opts: { dismissable?: boolean } = {}) {
  const finished: [string, string | undefined][] = []
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)

  await act(async () =>
    root.render(
      createElement(WakeBergaStep, {
        userId: 'user-1',
        dismissable: opts.dismissable ?? false,
        onCreateWorkspace: async () => ({ id: 'team-1' }) as never,
        onFinish: (teamId, channelId) => finished.push([teamId, channelId]),
      }),
    ),
  )
  await settle()

  return {
    host,
    finished,
    click: async (label: string) => {
      const btn = [...host.querySelectorAll('button')].find(
        (node) => node.textContent?.trim() === label,
      ) as unknown as HTMLButtonElement | undefined

      assert.ok(btn, `expected button "${label}"`)
      await act(async () => btn.click())
      await settle()
    },
    unmount: () => act(async () => root.unmount()),
  }
}

test('shows sleeping Berga, coming-soon IA do Mexerica, and lets user explore without connecting AI', async () => {
  const view = await render()
  const text = view.host.textContent ?? ''

  assert.match(text, /Wake up Berga/)
  assert.match(text, /CEO of your team/)
  assert.match(text, /IA do Mexerica/)
  assert.match(text, /Coming soon/)

  await view.click('Explore without connecting AI')
  assert.deepEqual(view.finished, [['team-1', undefined]])
  await view.unmount()
})

test('auto-skips straight into Berga chat when an AI is already connected on real first run', async () => {
  instances = [
    {
      id: 'rt-claude',
      provider: 'claude-code',
      status: 'active',
      local: { signedIn: true },
    } as unknown as RuntimeInstance,
  ]

  const view = await render({ dismissable: false })

  assert.deepEqual(remembered, [['team-1', 'user-1', 'berga-chat-1']])
  assert.deepEqual(view.finished, [['team-1', 'berga-chat-1']])
  await view.unmount()
})

test('falls back cleanly to workspace when openBergaChat fails with 409', async () => {
  openBergaResult = () => Promise.reject(new Error('no computer'))
  instances = [
    {
      id: 'rt-claude',
      provider: 'claude-code',
      status: 'active',
      local: { signedIn: true },
    } as unknown as RuntimeInstance,
  ]

  const view = await render({ dismissable: false })

  assert.deepEqual(view.finished, [['team-1', undefined]])
  await view.unmount()
})

test('wakes Berga when connecting an API key in dev preview mode and opens Berga on click', async () => {
  const view = await render({ dismissable: true })

  assert.match(view.host.textContent ?? '', /Wake up Berga/)
  await view.click('Mock connect key')
  assert.match(view.host.textContent ?? '', /Berga is awake/)

  await view.click('Talk to Berga')
  assert.deepEqual(view.finished, [['team-1', 'berga-chat-1']])
  await view.unmount()
})
