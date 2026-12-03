import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { RuntimeInstance } from '../../types/runtime'

// Run with: cd apps/desktop && bun test src/views/settings/CustomProviderSettings.test.tsx

// This Desktop's own state, as the main process broadcasts it after every change.
let local: Record<string, unknown> | null = null
const listeners = new Set<() => void>()

function broadcast(next: Record<string, unknown>) {
  local = next
  for (const listener of listeners) listener()
}

mock.module('../../hooks/useLocalRuntimeState', async () => {
  const { useSyncExternalStore } = await import('react')

  return {
    useLocalRuntimeState: () =>
      useSyncExternalStore(
        (listener: () => void) => {
          listeners.add(listener)

          return () => listeners.delete(listener)
        },
        () => local,
      ),
  }
})
mock.module('../../components/ui/toast', () => ({
  toast: { success: () => {}, apiError: () => {} },
}))

const { CustomProviderSettings } = await import('./CustomProviderSettings')

// What the main process answers a test or a save with, set per test.
let check: unknown = null
let refusal: Error | null = null

const AGENT = { available: true, online: true, cli: { installed: true, loggedIn: true } }
const HERE = {
  userId: 'u1',
  deviceId: 'd1',
  agents: { 'claude-code': AGENT, codex: AGENT },
}

function codex(local: Partial<NonNullable<RuntimeInstance['local']>>): RuntimeInstance {
  return {
    id: 'local_u1_d1_codex',
    provider: 'codex',
    label: 'Codex',
    kind: 'local',
    local: { ownerUserId: 'u1', deviceId: 'd1', deviceLabel: 'Studio Mac', ...local },
  } as RuntimeInstance
}

async function render(instance: RuntimeInstance) {
  const dom = new Window()
  const calls: unknown[][] = []

  Object.assign(dom, {
    api: {
      localRuntimeCheckCustomProvider: async (provider: string, value: unknown) => {
        calls.push(['check', provider, value])

        return check
      },
      localRuntimeSetCustomProvider: async (provider: string, value: unknown) => {
        calls.push([provider, value])
        if (refusal) throw refusal
        broadcast({
          ...local,
          customProviders: value ? { [provider]: { ...(value as object), apiKey: undefined } } : {},
        })

        return local
      },
    },
  })
  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(CustomProviderSettings, { instance })))

  return { dom, container, calls, unmount: () => act(() => root.unmount()) }
}

const button = (container: { querySelectorAll: (s: string) => Iterable<unknown> }, name: string) =>
  [...(container.querySelectorAll('button') as Iterable<HTMLButtonElement>)].find(
    (candidate) => candidate.textContent === name,
  )

function type(dom: Window, input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set

  setter?.call(input, value)
  input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
}

test('this computer’s own Codex sets up, shows and removes its custom provider', async () => {
  broadcast(HERE)
  const { dom, container, calls, unmount } = await render(codex({}))

  try {
    assert.ok(container.textContent?.includes('Custom provider'))
    await act(async () => button(container, 'Set up')?.click())
    const baseUrl = container.querySelector('input[type="url"]') as unknown as HTMLInputElement
    const apiKey = container.querySelector('input[type="password"]') as unknown as HTMLInputElement
    const models = container.querySelector('textarea') as unknown as HTMLTextAreaElement

    await act(async () => {
      type(dom, baseUrl, 'https://gateway.example.com/v1')
      type(dom, apiKey, 'sk-fictional')
      type(dom, models, 'model-a\nmodel-b')
    })
    await act(async () => {
      container
        .querySelector('form')
        ?.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }) as never)
    })
    assert.deepEqual(calls, [
      [
        'codex',
        {
          baseUrl: 'https://gateway.example.com/v1',
          models: ['model-a', 'model-b'],
          apiKey: 'sk-fictional',
        },
      ],
    ])
    // Saved: the row now reads the broadcast state.
    assert.ok(container.textContent?.includes('gateway.example.com · model-a, model-b'))
    await act(async () => button(container, 'Remove')?.click())
    assert.deepEqual(calls[1], ['codex', null])
    assert.ok(button(container, 'Set up'))
  } finally {
    await unmount()
  }
})

test('a saved provider whose key cannot be read says so', async () => {
  broadcast({
    ...HERE,
    agents: {
      ...HERE.agents,
      codex: { ...AGENT, cli: { installed: true, loggedIn: false, customProvider: 'gw.example' } },
    },
    customProviders: { codex: { baseUrl: 'https://gw.example', models: [] } },
  })
  const { container, unmount } = await render(codex({}))

  try {
    assert.ok(container.querySelector('[role="alert"]')?.textContent?.includes('API key'))
  } finally {
    await unmount()
  }
})

test('Maritaca prefills only a new OpenCode provider and never reuses a typed key', async () => {
  broadcast({ ...HERE, agents: { ...HERE.agents, opencode: AGENT } })
  const { dom, container, calls, unmount } = await render({
    ...codex({}),
    id: 'local_u1_d1_opencode',
    provider: 'opencode',
  })

  try {
    await act(() => button(container, 'Set up')?.click())
    const key = container.querySelector('input[type="password"]') as unknown as HTMLInputElement

    await act(() => type(dom, key, 'other-provider-fixture'))
    await act(() => button(container, 'Maritaca AI')?.click())
    assert.equal(key.value, '')
    assert.equal(key.required, true)
    assert.equal(button(container, 'Test connection')?.disabled, true)
    assert.deepEqual(calls, [])

    await act(() => type(dom, key, 'maritaca-fixture'))
    await act(() => container.querySelector('form')?.requestSubmit())
    assert.deepEqual(calls, [
      [
        'opencode',
        {
          baseUrl: 'https://chat.maritaca.ai/api',
          models: ['S5', 'S5-br-sp'],
          apiKey: 'maritaca-fixture',
        },
      ],
    ])
    assert.match(container.textContent ?? '', /S5, S5-br-sp/)
    await act(() => button(container, 'Edit')?.click())
    assert.equal(button(container, 'Maritaca AI'), undefined)
    assert.equal(container.querySelector('input[type="password"]'), null)
  } finally {
    await unmount()
  }
})

test('only a runtime this computer lists has one', async () => {
  broadcast(HERE)
  for (const instance of [
    codex({ deviceId: 'elsewhere' }),
    codex({ ownerUserId: 'someone-else' }),
    codex({ instanceId: 'second' }),
    { ...codex({}), provider: 'opencode' } as RuntimeInstance,
    { ...codex({}), local: undefined, kind: 'managed' } as RuntimeInstance,
  ]) {
    const { container, unmount } = await render(instance)

    assert.equal(container.textContent, '', JSON.stringify(instance.local ?? instance.kind))
    await unmount()
  }
})

test('changing an OpenCode endpoint clears the typed key before testing or saving', async () => {
  broadcast({ ...HERE, agents: { ...HERE.agents, opencode: AGENT } })
  const { dom, container, calls, unmount } = await render({
    ...codex({}),
    id: 'local_u1_d1_opencode',
    provider: 'opencode',
  })

  try {
    await act(() => button(container, 'Set up')?.click())
    await act(() => button(container, 'Maritaca AI')?.click())
    const url = container.querySelector('input[type="url"]') as unknown as HTMLInputElement
    const key = container.querySelector('input[type="password"]') as unknown as HTMLInputElement
    const models = container.querySelector('textarea') as unknown as HTMLTextAreaElement

    await act(() => type(dom, key, 'maritaca-fixture'))
    await act(() => type(dom, models, 'S5'))
    assert.equal(key.value, 'maritaca-fixture')
    await act(() => type(dom, url, `${url.value}/different-path`))
    assert.equal(key.value, '')
    assert.equal(button(container, 'Test connection')?.disabled, true)
    await act(() => container.querySelector('form')?.requestSubmit())
    assert.deepEqual(calls, [])
    await act(() => type(dom, key, 'second-fixture'))

    const destination = { baseUrl: 'http://localhost:4000/v1', models: ['S5'] }
    await act(() => type(dom, url, destination.baseUrl))
    assert.equal(key.value, '')
    await act(() => button(container, 'Test connection')?.click())
    await act(() => container.querySelector('form')?.requestSubmit())
    assert.deepEqual(calls, [
      ['check', 'opencode', destination],
      ['opencode', destination],
    ])
  } finally {
    await unmount()
  }
})

test('the form checks the URL as it is typed, tests it, and keeps a refusal in place', async () => {
  broadcast({
    ...HERE,
    customProviders: { codex: { baseUrl: 'https://gw.example/v1', models: [] } },
  })
  const { dom, container, calls, unmount } = await render(codex({}))
  const submit = () =>
    container
      .querySelector('form')
      ?.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }) as never)

  try {
    await act(async () => button(container, 'Edit')?.click())
    // The saved key is not a field until it is replaced.
    assert.equal(container.querySelector('input[type="password"]'), null)
    assert.ok(container.textContent?.includes('•••• saved'))
    const baseUrl = container.querySelector('input[type="url"]') as unknown as HTMLInputElement
    check = { host: 'gw.example', reached: false }
    await act(async () => button(container, 'Test connection')?.click())
    assert.deepEqual(calls.at(-1), [
      'check',
      'codex',
      { baseUrl: 'https://gw.example/v1', models: [] },
    ])

    await act(async () => type(dom, baseUrl, 'http://gw.example/v1'))
    assert.ok(container.textContent?.includes('The base URL must use https://'))
    assert.equal(button(container, 'Test connection')?.disabled, true)
    await act(async () => type(dom, baseUrl, 'https://gw.example/v1'))
    const key = container.querySelector('input[type="password"]') as unknown as HTMLInputElement

    assert.equal(key.value, '')
    assert.equal(key.required, true)
    assert.doesNotMatch(container.textContent ?? '', /saved/)
    assert.equal(button(container, 'Test connection')?.disabled, true)
    assert.equal(container.querySelector('form')?.checkValidity(), false)
    await act(async () => type(dom, key, 'replacement-fixture'))
    await act(async () => button(container, 'Test connection')?.click())
    assert.deepEqual(calls.at(-1), [
      'check',
      'codex',
      { baseUrl: 'https://gw.example/v1', models: [], apiKey: 'replacement-fixture' },
    ])
    assert.ok(container.textContent?.includes('Couldn’t reach gw.example within 10 s'))
    assert.ok(button(container, 'Save anyway'))
    check = {
      host: 'gw.example',
      reached: true,
      ms: 212,
      failure: { reason: 'api', request: 'POST /responses → 404 Not Found' },
    }
    await act(async () => button(container, 'Test connection')?.click())
    assert.ok(container.textContent?.includes('Reached gw.example in 212 ms'))
    assert.ok(container.querySelector('pre')?.textContent?.includes('404 Not Found'))
    refusal = Object.assign(new Error('No credential store.'), {
      code: 'custom_provider_not_saved',
    })
    await act(async () => submit())
    assert.ok(container.querySelector('[role="alert"]')?.textContent?.includes('credential store'))
  } finally {
    refusal = null
    await unmount()
  }
})
