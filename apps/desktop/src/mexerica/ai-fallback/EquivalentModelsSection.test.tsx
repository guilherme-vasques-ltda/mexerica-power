import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type {
  EquivalentModels,
  EquivalentModelsPatch,
} from '../../../shared/mexerica/equivalent-models'
import type { AppSelectOption } from '../../components/ui/select'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  localStorage: { getItem: () => 'en', setItem: () => {} },
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

mock.module('../../components/ui/select', () => ({
  AppSelect: (props: {
    id: string
    value: string
    options: AppSelectOption[]
    disabled?: boolean
    onValueChange: (value: string) => void
  }) => (
    <select
      id={props.id}
      value={props.value}
      disabled={props.disabled}
      onChange={(event) => props.onValueChange(event.target.value)}
    >
      {props.options.map(({ value, label }) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  ),
}))
const errors: string[] = []

mock.module('../../components/ui/toast', () => ({
  toast: { error: (message: string) => errors.push(message) },
}))

let role: 'ADMINISTRATOR' | 'VIEWER'
let settings: EquivalentModels | null
let fail = false
let reads = 0
const patches: EquivalentModelsPatch[] = []

Object.assign(dom, {
  api: {
    atlasListTeamMembers: async () => [{ id: 'person', role }],
    atlasListRuntimeInstances: async () => [
      { id: 'first', label: 'Claude Code', provider: 'claude-code', kind: 'development' },
      { id: 'second', label: 'Codex', provider: 'codex', kind: 'development' },
    ],
    atlasGetRuntimeFallback: async () => ({ fallbacks: { first: 'second' } }),
    atlasGetRuntimeModelConfig: async (_team: string, runtimeId: string) => ({
      options: [{ kind: 'model', options: [{ value: `${runtimeId}-model`, name: 'Example' }] }],
    }),
    mexericaReadEquivalentModels: async () => {
      reads++

      return settings
    },
    mexericaSaveEquivalentModels: async (_team: string, patch: EquivalentModelsPatch) => {
      patches.push(patch)
      if (fail) throw new Error('Test failure')
      settings = { ...settings!, ...patch }

      return settings
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { EquivalentModelsSection } = await import('./EquivalentModelsSection')
const settle = async () => {
  for (let index = 0; index < 6; index++) await act(() => Bun.sleep(5))
}

async function show(run: (node: HTMLElement) => Promise<void>) {
  const node = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(node)

  try {
    await act(() => root.render(<EquivalentModelsSection teamId="team" userId="person" />))
    await settle()
    await run(node)
  } finally {
    await act(() => root.unmount())
    queryClient.clear()
  }
}

test('a member cannot open the controls and an old server does not show them', async () => {
  role = 'VIEWER'
  settings = { enabled: true, models: [] }
  await show(async (node) => {
    assert.equal(node.querySelector('section'), null)
    assert.equal(reads, 0)
  })
  role = 'ADMINISTRATOR'
  settings = null
  await show(async (node) => {
    assert.equal(node.querySelector('section'), null)
    assert.equal(reads, 1)
  })
})

test('an administrator can save two models and turning off the feature preserves them', async () => {
  role = 'ADMINISTRATOR'
  settings = { enabled: true, models: [] }
  await show(async (node) => {
    const [first, second] = Array.from(node.querySelectorAll<HTMLSelectElement>('select'))
    const toggle = node.querySelector<HTMLButtonElement>('[role="switch"]')!
    const save = node.querySelector<HTMLButtonElement>('button:not([role="switch"])')!
    const choose = (select: HTMLSelectElement, value: string) =>
      act(() => {
        select.value = value
        select.dispatchEvent(new dom.Event('change', { bubbles: true }) as unknown as Event)
      })

    assert.equal(toggle.getAttribute('aria-checked'), 'true')
    assert.equal(save.disabled, true)
    await choose(first!, 'first-model')
    assert.equal(save.disabled, true)
    await choose(second!, 'second-model')
    assert.equal(save.disabled, false)
    await act(() => save.click())
    await settle()
    await act(() => toggle.click())
    await settle()
    assert.deepEqual(patches, [
      {
        models: [
          { runtimeId: 'first', model: 'first-model' },
          { runtimeId: 'second', model: 'second-model' },
        ],
      },
      { enabled: false },
    ])
    assert.equal(settings?.enabled, false)
    assert.equal(settings?.models.length, 2)
    assert.equal(node.querySelector('select'), null)
  })
})

test('a rejected save leaves the last saved value in place and shows an error', async () => {
  role = 'ADMINISTRATOR'
  settings = { enabled: true, models: [] }
  fail = true
  await show(async (node) => {
    const toggle = node.querySelector<HTMLButtonElement>('[role="switch"]')!

    await act(() => toggle.click())
    await settle()
    assert.equal(toggle.getAttribute('aria-checked'), 'true')
    assert.deepEqual(errors, ['Could not save'])
  })
})
