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
const engineRename = mock(async (_id: string, _label: string) => {})
const engineRemove = mock(async (_id: string) => {})
const engineAdoptLegacy = mock(async (_team: string, _id: string) => null)
let engine: LocalEngine | null = null
let enabled = true
let externalProtocol: CompatibleProtocol = 'anthropic-messages'

Object.assign(dom, {
  api: {
    mexericaModelCheck: check,
    localRuntimeCheckCustomProvider: legacyCheck,
    localRuntimeSetCustomProvider: save,
    engineConnect: engineSave,
    engineRename,
    engineRemove,
    engineAdoptLegacy,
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
mock.module('./state', () => ({
  useConnectAiLinks: () => [link],
  useConnectAiCard: () => undefined,
  useLegacyAiLinks: () => ({ data: [link] }),
  setConnectAiLinks: mock(),
}))
mock.module('./bots', () => ({ useBotsOn: () => [] }))
mock.module('../engine/useEngineEnabled', () => ({
  useEngineCapability: () => ({ available: enabled, checking: false }),
}))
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
  async function click(
    label: string,
    scope: Pick<typeof container, 'querySelectorAll'> = container,
  ) {
    const button = [...scope.querySelectorAll('button')].find((item) => {
      const shown = item.cloneNode(true) as typeof item

      shown.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove())

      return shown.textContent?.startsWith(label)
    })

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

const text = (ui: { container: { textContent: string | null } }) => ui.container.textContent ?? ''

test('a saved OpenCode card is neither edited nor created by Connect your AI', async () => {
  for (const supported of [false, true]) {
    enabled = supported
    check.mockClear()
    save.mockClear()
    legacyCheck.mockClear()
    engineSave.mockClear()
    dropDraft()
    const ui = await openSettings()

    try {
      await ui.click('Add connection')
      if (supported) await ui.click('Other compatible AI')
      else assert.doesNotMatch(text(ui), /Other compatible AI/)
      assert.doesNotMatch(text(ui), /Replace key/)
      assert.equal(check.mock.calls.length, 0)
      assert.equal(legacyCheck.mock.calls.length, 0)
      assert.equal(save.mock.calls.length, 0)
      assert.equal(engineSave.mock.calls.length, 0)
    } finally {
      await ui.close()
      dropDraft()
    }
  }
})

test('the direct card opens its own protocol without reusing the paired OpenCode address', async () => {
  enabled = true
  check.mockClear()
  save.mockClear()
  engineSave.mockClear()
  externalProtocol = 'openai-chat'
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
    await ui.click('Direct card')
    assert.match(text(ui), /Connect your AI.*Direct card/s)
    await ui.click('Replace key')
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
    assert.equal((input as { instanceId: string }).instanceId, 'engine-fixture')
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

test('the provider counts both profiles and edits only the selected connection', async () => {
  enabled = true
  engineSave.mockClear()
  engineRename.mockClear()
  engineRemove.mockClear()
  engine = {
    build: 'fixture',
    profiles: [1, 2].map((number) => ({
      instanceId: `engine-${number}`,
      runtimeId: `embedded-${number}`,
      label: `Maritaca AI - Connection ${number}`,
      kind: 'card',
      card: 'maritaca',
      ready: true,
      primary: true,
      number,
      model,
    })),
  }
  const ui = await openSettings()

  try {
    const rows = [...ui.container.querySelectorAll('ol[aria-label="Connections"] > li')]

    assert.equal(rows.length, 2)
    assert.match(rows[0].textContent ?? '', /Connection 1/)
    assert.match(rows[1].textContent ?? '', /Connection 2/)
    await ui.click('Maritaca AI - Connection 2', rows[1])
    await ui.click('Rename')
    await fill(ui.container.querySelector('input'), 'Studio')
    await ui.click('Save')
    assert.deepEqual(engineRename.mock.calls, [['engine-2', 'Studio']])
    await ui.click('Connect your AI')
    await ui.click('Add connection')
    assert.match(text(ui), /Maritaca AI2 connections/)
    await ui.click('Maritaca AI')
    assert.match(text(ui), /Add connection.*Maritaca AI/s)
    assert.ok(ui.container.querySelector('input[type=password]'))
    assert.equal(engineSave.mock.calls.length, 0)
    assert.equal(engineRemove.mock.calls.length, 0)
  } finally {
    await ui.close()
    dropDraft()
    engine = null
  }
})

test('an old saved key is offered inside its provider page, with no extra banner or internal name', async () => {
  enabled = true
  engineAdoptLegacy.mockClear()
  engineSave.mockClear()
  engine = {
    build: 'fixture',
    profiles: [],
    legacy: [{ instanceId: 'legacy-card', card: 'maritaca' }],
  }
  const ui = await openSettings()

  try {
    assert.doesNotMatch(text(ui), /saved key|Engine/i)
    await ui.click('Add connection')
    assert.match(text(ui), /Maritaca AIKey already saved/)
    await ui.click('Maritaca AI')
    assert.match(text(ui), /Use the saved key/)
    assert.doesNotMatch(text(ui), /Engine|OpenCode|\bPi\b/)
    assert.equal(ui.container.querySelector('input[type=password]'), null)
    const choice = ui.container.querySelector('[role="checkbox"]')

    assert.equal(choice?.getAttribute('aria-checked'), 'true')
    const connect = [...ui.container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Connect',
    )

    assert.ok(connect && !connect.disabled)
    await act(async () => connect.click())
    assert.deepEqual(engineAdoptLegacy.mock.calls, [['fixture-team', 'legacy-card']])
    const box = ui.container.querySelector<HTMLInputElement>('input[type=checkbox]')

    assert.ok(box)
    await act(async () => box.click())
    assert.ok(ui.container.querySelector('input[type=password]'))
    assert.equal(engineSave.mock.calls.length, 0)
  } finally {
    await ui.close()
    dropDraft()
    engine = null
  }
})

test('a gateway card says the conversation goes to it with the person’s key', async () => {
  enabled = true
  engine = { build: 'fixture', profiles: [] }
  for (const [selected, name] of [
    ['impossibl', 'Impossibl'],
    ['concentrate', 'Concentrate AI'],
    ['openrouter', undefined],
  ] as const) {
    keepDraft({ selected, url: '', model: '' })
    const ui = await openSettings()

    try {
      assert.equal(
        ui.container.textContent?.includes('The conversation content goes to'),
        name !== undefined,
      )
      if (name)
        assert.ok(
          ui.container.textContent?.includes(
            `The conversation content goes to ${name} using your key.`,
          ),
        )
    } finally {
      await ui.close()
      dropDraft()
    }
  }
})

test('only the Vercel card explains the Token Pass and how the key is billed', async () => {
  enabled = true
  engine = { build: 'fixture', profiles: [] }
  for (const [selected, shown] of [
    ['vercel-ai-gateway', true],
    ['openrouter', false],
  ] as const) {
    keepDraft({ selected, url: '', model: '' })
    const ui = await openSettings()

    try {
      const note = ui.container.querySelector('[role="note"]')

      if (!shown) {
        assert.equal(note, null, selected)
        continue
      }
      assert.ok(note)
      assert.match(note.textContent ?? '', /Vercel Token Pass/)
      assert.match(note.textContent ?? '', /billed separately/)
      assert.match(note.textContent ?? '', /Restrict to Token Pass only/)
      const link = note.querySelector('a')

      assert.equal(
        link?.getAttribute('href'),
        'https://vercel.com/docs/ai-gateway/token-pass/getting-started',
      )
      assert.equal(link?.getAttribute('target'), '_blank')
      assert.equal(link?.getAttribute('rel'), 'noopener noreferrer')
    } finally {
      await ui.close()
      dropDraft()
    }
  }
  engine = null
})
