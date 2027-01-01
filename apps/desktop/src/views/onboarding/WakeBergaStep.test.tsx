import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, StrictMode } from 'react'

import type { LocalRuntimeState } from '../../api/device-types'
import type { ConnectAiLink } from '../../mexerica/connect-ai/links'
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

class MockBergaError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

let localState: LocalRuntimeState | null = null
let instances: RuntimeInstance[] = []
let connectLinks: ConnectAiLink[] = []
let resolveTeamResult: () => Promise<string> = () => Promise.resolve('team-1')
let openBergaResult: () => Promise<string> = () => Promise.resolve('berga-chat-1')
const remembered: [string, string, string][] = []
const needsComputerCalls: [string, string, boolean][] = []

void mock.module('../../hooks/useLocalRuntimeState', () => ({
  useLocalRuntimeState: () => localState,
}))
void mock.module('../../hooks/useRuntimeInstances', () => ({
  useRuntimeInstances: () => ({ instances, loading: false }),
}))
void mock.module('../../mexerica/connect-ai/state', () => ({
  useLegacyAiLinks: () => ({ data: connectLinks, isLoading: false }),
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
  resolveOwnTeam: () => resolveTeamResult(),
}))
void mock.module('../../mexerica/berga/client', () => ({
  BergaError: MockBergaError,
  openBergaChat: () => openBergaResult(),
}))
void mock.module('../../mexerica/berga/shell', () => ({
  markNeedsComputer: (teamId: string, userId: string, needs: boolean) => {
    needsComputerCalls.push([teamId, userId, needs])
  },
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
  needsComputerCalls.length = 0
  instances = []
  connectLinks = []
  resolveTeamResult = () => Promise.resolve('team-1')
  openBergaResult = () => Promise.resolve('berga-chat-1')
  localState = {
    userId: 'user-1',
    connection: 'online',
    instances: [{ instanceId: 'inst-1' }],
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

test('shows sleeping Berga, localized Mexerica AI coming soon, and lets user explore without connecting AI', async () => {
  // Unlinked OpenCode alone does NOT count as connected AI and must not auto-skip.
  instances = [
    {
      id: 'rt-opencode-free',
      provider: 'opencode',
      status: 'active',
      local: { signedIn: true },
    } as unknown as RuntimeInstance,
  ]

  const view = await render()
  const text = view.host.textContent ?? ''

  assert.match(text, /Wake up Berga/)
  assert.match(text, /CEO of your team/)
  assert.match(text, /Mexerica AI/)
  assert.match(text, /Coming soon/)
  assert.deepEqual(view.finished, [])

  await view.click('Explore without connecting AI')
  assert.deepEqual(view.finished, [['team-1', undefined]])
  await view.unmount()
})

test('auto-skips straight into Berga chat when an OpenCode key link is already connected on real first run', async () => {
  instances = [
    {
      id: 'rt-opencode-card',
      provider: 'opencode',
      status: 'active',
      local: { signedIn: true },
    } as unknown as RuntimeInstance,
  ]
  connectLinks = [{ instanceId: 'inst-1', runtimeId: 'rt-opencode-card', card: 'openrouter' }]

  const view = await render({ dismissable: false })

  assert.deepEqual(remembered, [['team-1', 'user-1', 'berga-chat-1']])
  assert.deepEqual(view.finished, [['team-1', 'berga-chat-1']])
  await view.unmount()
})

test('marks needsComputer and falls back cleanly when openBergaChat returns BergaError 409', async () => {
  openBergaResult = () => Promise.reject(new MockBergaError(409, 'no computer'))
  instances = [
    {
      id: 'rt-claude',
      provider: 'claude-code',
      status: 'active',
      local: { signedIn: true },
    } as unknown as RuntimeInstance,
  ]

  const view = await render({ dismissable: false })

  assert.deepEqual(needsComputerCalls, [['team-1', 'user-1', true]])
  assert.deepEqual(view.finished, [['team-1', undefined]])
  await view.unmount()
})

test('shows a plain retryable error, never the raw message, when team creation fails, then recovers on Retry', async () => {
  let failOnce = true

  resolveTeamResult = () => {
    if (failOnce) {
      failOnce = false

      return Promise.reject(new Error('network blip'))
    }

    return Promise.resolve('team-1')
  }

  const view = await render({ dismissable: true })

  const alert = view.host.querySelector('[role="alert"]')?.textContent ?? ''

  assert.match(alert, /We couldn’t create your team\. Try again\./)
  assert.doesNotMatch(view.host.textContent ?? '', /network blip/)
  await view.click('Retry')
  assert.equal(view.host.querySelector('[role="alert"]'), null)

  await view.click('Mock connect key')
  assert.match(view.host.textContent ?? '', /Berga is awake/)

  await view.click('Talk to Berga')
  assert.deepEqual(view.finished, [['team-1', 'berga-chat-1']])
  await view.unmount()
})

test('replaying the onboarding effect resolves a new workspace only once', async () => {
  let resolutions = 0

  resolveTeamResult = async () => {
    resolutions++

    return 'team-1'
  }
  const host = dom.document.createElement('div')
  const root = createRoot(host as unknown as HTMLElement)

  try {
    await act(async () =>
      root.render(
        createElement(
          StrictMode,
          null,
          createElement(WakeBergaStep, {
            userId: 'user-1',
            onCreateWorkspace: async () => ({ id: 'team-1' }) as never,
            onFinish: () => {},
          }),
        ),
      ),
    )
    await settle()
    assert.equal(resolutions, 1)
  } finally {
    await act(async () => root.unmount())
  }
})

test('in the browser with no AI, says to connect it in the computer app', async () => {
  const page = globalThis as { mexericaNoComputer?: boolean }

  page.mexericaNoComputer = true
  instances = []
  localState = null

  try {
    const view = await render({ dismissable: true })
    const text = view.host.textContent ?? ''

    assert.match(text, /Connect your AI in the Mexerica app on a computer/)
    assert.doesNotMatch(text, /Use your existing Claude or ChatGPT plan/)
    await view.unmount()
  } finally {
    delete page.mexericaNoComputer
  }
})
