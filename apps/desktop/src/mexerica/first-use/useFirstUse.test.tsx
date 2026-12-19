import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { LocalRuntimeState } from '../../api/device-types'
import type { RuntimeInstance } from '../../types/runtime'
import type { ConnectAiLink } from '../connect-ai/links'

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
let runtimeInstances: RuntimeInstance[] = []
let connectLinks: ConnectAiLink[] = []
let linksLoading = false

mock.module('../../hooks/useLocalRuntimeState', () => ({
  useLocalRuntimeState: () => localState,
}))
mock.module('../../hooks/useRuntimeInstances', () => ({
  useRuntimeInstances: () => ({ instances: runtimeInstances, loading: false }),
}))
mock.module('../connect-ai/state', () => ({
  useLegacyAiLinks: () => ({ data: connectLinks, isLoading: linksLoading }),
}))

const { useFirstUse } = await import('./useFirstUse')
const { createRoot } = await import('react-dom/client')

function Probe({ teamId }: { teamId: string }) {
  const result = useFirstUse(teamId)

  return createElement('pre', { 'data-probe': '' }, JSON.stringify(result))
}

async function read(teamId = 'team-1') {
  const host = dom.document.createElement('div')
  const root = createRoot(host as unknown as HTMLElement)

  await act(async () => root.render(createElement(Probe, { teamId })))
  const parsed = JSON.parse(host.querySelector('[data-probe]')?.textContent ?? '{}')

  await act(async () => root.unmount())

  return parsed as { loading: boolean; ai: boolean; computer: string; next: string }
}

beforeEach(() => {
  linksLoading = false
  localState = {
    userId: 'user-1',
    connection: 'online',
    instances: [{ instanceId: '11111111-1111-1111-1111-111111111111' }],
    agents: {
      'claude-code': { cli: { installed: false } },
      codex: { cli: { installed: false } },
    },
  } as unknown as LocalRuntimeState
  runtimeInstances = [
    {
      id: 'rt-opencode-card',
      provider: 'opencode',
      status: 'active',
      local: { signedIn: true },
    } as unknown as RuntimeInstance,
  ]
  connectLinks = []
})

test('unlinked OpenCode alone does not count as connected AI', async () => {
  const res = await read()

  assert.equal(res.loading, false)
  assert.equal(res.ai, false)
  assert.equal(res.next, 'ai')
})

test('reports loading while connect-ai links are still loading', async () => {
  linksLoading = true
  const res = await read()

  assert.equal(res.loading, true)
})

test('an OpenCode runtime linked via Connect your AI counts as connected AI', async () => {
  connectLinks = [
    {
      instanceId: '11111111-1111-1111-1111-111111111111',
      runtimeId: 'rt-opencode-card',
      card: 'openrouter',
    },
  ]
  const res = await read()

  assert.equal(res.loading, false)
  assert.equal(res.ai, true)
  assert.equal(res.computer, 'ready')
  assert.equal(res.next, 'bot')
})
