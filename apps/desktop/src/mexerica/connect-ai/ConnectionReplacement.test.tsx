import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { CheckInput } from './checks'
import type { AppSelectOption } from '../../components/ui/select'
import type { CompatibleProtocol } from '../compatible-provider-types'
import type { LocalEngine } from '../engine/contract'

const dom = new Window()
const address = 'https://compatible.invalid/v1'
const model = 'fixture-saved-model'
const link = { card: 'other', instanceId: 'external-instance', runtimeId: 'external-runtime' }
const user = { id: 'fixture-user' }
const check = mock(async (_input: CheckInput) => ({ status: 'ok' }))
const legacyCheck = mock(async () => ({ reached: true, modelIds: [model] }))
const save = mock(async (_runtime: string, _input: unknown, _instanceId: string) => ({}))
const engineSave = mock(async (_team: string, _input: unknown) => ({
  runtimeId: 'embedded-fixture',
}))
let engine: LocalEngine | null = null
let enabled = true
let externalProtocol: CompatibleProtocol = 'anthropic-messages'

Object.assign(dom, {
  api: {
    mexericaModelCheck: check,
    localRuntimeCheckCustomProvider: legacyCheck,
    localRuntimeSetCustomProvider: save,
    engineConnect: engineSave,
  },
})
for (const [key, value] of Object.entries({
  localStorage: { getItem: () => 'en', setItem: mock() },
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, value })
}

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => user }))
mock.module('../../hooks/useThisComputer', () => ({
  useThisComputer: () => ({ userId: user.id, deviceId: 'fixture-device' }),
}))
mock.module('../../hooks/useLocalRuntimeState', () => ({
  useLocalRuntimeState: () => ({
    agents: { opencode: {} },
    instanceProviders: {
      [link.instanceId]: {
        baseUrl: address,
        models: [model],
        name: 'Fixture card',
        type: externalProtocol,
      },
    },
  }),
}))
mock.module('../engine/useEngineOffer', () => ({
  useEngineOffer: () => ({ data: engine, isError: false, isLoading: false, refetch: mock() }),
}))
mock.module('./state', () => ({ useConnectAiLinks: () => [link], setConnectAiLinks: mock() }))
mock.module('./bots', () => ({ useBotsOn: () => [] }))
mock.module('../engine/useEngineEnabled', () => ({ useEngineEnabled: () => enabled }))
mock.module('./mexerica-ai-offer', () => ({
  useMexericaAiModels: () => ({ data: [] }),
  useLegacyAiOffer: () => false,
}))
mock.module('../../components/ui/select', () => ({
  AppSelect: (props: { ariaLabel: string; value: string; options: AppSelectOption[] }) => (
    <select aria-label={props.ariaLabel} value={props.value} disabled>
      {props.options.map(({ value, label }) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  ),
}))

const { createRoot } = await import('react-dom/client')
const { ConnectAiSection } = await import('./ConnectAiSection')
const { dropDraft, keepDraft } = await import('./connectAiDraft')

async function openSettings() {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(<ConnectAiSection teamId="fixture-team" />))
  async function click(label: string) {
    const button = [...container.querySelectorAll('button')].find((item) =>
      item.textContent?.startsWith(label),
    )

    assert.ok(button, `Missing ${label}`)
    assert.equal(button.disabled, false)
    await act(async () => button.click())
  }

  return { container, click, close: () => act(() => root.unmount()) }
}

async function fill(input: unknown, value: string) {
  const setValue = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

  assert.ok(input instanceof dom.HTMLInputElement && setValue)
  await act(async () => {
    setValue.call(input, value)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

test('reopening Connect your AI keeps the protocol of a saved Messages card when replacing its key', async () => {
  dropDraft()
  const initial = await openSettings()

  try {
    await initial.click('Other compatible AI')
  } finally {
    await initial.close()
  }
  const reopened = await openSettings()

  try {
    await reopened.click('Replace')
    assert.equal(check.mock.calls.length, 0)
    const protocol = reopened.container.querySelector('select[aria-label="Protocol"]')

    assert.ok(protocol instanceof dom.HTMLSelectElement)
    assert.equal(protocol.value, 'anthropic-messages')
    assert.equal(reopened.container.querySelector('input[type=url]')?.value, address)

    await fill(
      reopened.container.querySelector('input[type=password]'),
      'fixture-replacement-value',
    )
    assert.equal(check.mock.calls.length, 0)
    await reopened.click('Test key')
    assert.equal(check.mock.calls[0]?.[0].protocol, 'anthropic-messages')
    await reopened.click('Save')
    const [runtime, settings, id] = save.mock.calls[0]

    assert.equal(runtime, 'opencode')
    assert.equal(id, link.instanceId)
    assert.deepEqual(
      { ...(settings as Record<string, unknown>), apiKey: undefined },
      {
        baseUrl: address,
        models: [model],
        type: 'anthropic-messages',
        name: new URL(address).hostname,
        apiKey: undefined,
      },
    )
  } finally {
    await reopened.close()
    dropDraft()
  }
})

test('without support the original form verifies automatically and saves to the same OpenCode', async () => {
  check.mockClear()
  save.mockClear()
  enabled = false
  keepDraft({ selected: 'other', url: address, model: '' })
  const ui = await openSettings()

  try {
    await ui.click('Replace')
    assert.match(ui.container.textContent, /Model \(optional\)/)
    assert.doesNotMatch(ui.container.textContent, /Test key|Protocol/)
    await fill(ui.container.querySelector('input[type=password]'), 'fixture-replacement-value')
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 650)))
    assert.equal(legacyCheck.mock.calls.length, 1)
    assert.equal(check.mock.calls.length, 0)
    await ui.click('Save')
    assert.equal(save.mock.calls[0]?.[0], 'opencode')
    assert.equal(save.mock.calls[0]?.[2], link.instanceId)
    assert.equal(engineSave.mock.calls.length, 0)
  } finally {
    enabled = true
    await ui.close()
    dropDraft()
  }
})

test('the direct Engine card opens its own protocol without reusing the paired OpenCode address', async () => {
  check.mockClear()
  save.mockClear()
  externalProtocol = 'openai-chat'
  keepDraft({ selected: 'other', url: address, model: '' })
  engine = {
    build: 'fixture',
    profiles: [
      {
        instanceId: 'engine-fixture',
        runtimeId: 'embedded-fixture',
        label: 'Direct card',
        kind: 'card',
        card: 'other',
        ready: true,
        primary: true,
        protocol: 'anthropic-messages',
        model: 'fixture-direct-model',
      },
    ],
  }
  const ui = await openSettings()

  try {
    await ui.click('Replace')
    const protocol = ui.container.querySelector('select[aria-label="Protocol"]')
    const url = ui.container.querySelector('input[type=url]')

    assert.ok(protocol instanceof dom.HTMLSelectElement)
    assert.equal(protocol.value, 'anthropic-messages')
    assert.equal(url?.value, '')
    await fill(ui.container.querySelector('input[type=password]'), 'fixture-direct-key')
    assert.equal(check.mock.calls.length, 0)
    const keyButton = [...ui.container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Test key',
    )

    assert.ok(keyButton?.disabled)
    const replacement = 'https://direct-provider.invalid/v1'

    await fill(url, replacement)
    await ui.click('Test key')
    assert.equal(check.mock.calls[0]?.[0].protocol, 'anthropic-messages')
    assert.equal(check.mock.calls[0]?.[0].baseUrl, replacement)
    await ui.click('Save')
    const [team, input] = engineSave.mock.calls[0]
    const settings = (input as { value: { type: string; baseUrl: string; models: string[] } }).value

    assert.equal(team, 'fixture-team')
    assert.equal(settings.type, 'anthropic-messages')
    assert.equal(settings.baseUrl, replacement)
    assert.deepEqual(settings.models, ['fixture-direct-model'])
    assert.equal(save.mock.calls.length, 0)
  } finally {
    await ui.close()
    dropDraft()
    engine = null
    externalProtocol = 'anthropic-messages'
  }
})
