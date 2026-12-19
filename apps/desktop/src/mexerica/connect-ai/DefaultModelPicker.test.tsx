import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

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

let role = 'ADMINISTRATOR'
let stored: unknown = { defaultModel: null }
const saves: unknown[] = []

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'ana' }) }))
mock.module('../../components/ui/select', () => ({
  AppSelect: (props: {
    value: string
    options: AppSelectOption[]
    disabled?: boolean
    ariaLabel?: string
    onValueChange: (value: string) => void
  }) => (
    <select
      aria-label={props.ariaLabel}
      value={props.value}
      disabled={props.disabled}
      onChange={(event) => props.onValueChange(event.target.value)}
    >
      {props.options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}))
Object.assign(dom, {
  api: {
    atlasListTeamMembers: async () => [{ id: 'ana', role }],
    mexericaTeamDefaultModel: async () => stored,
    mexericaSaveTeamDefaultModel: async (_team: string, value: unknown) => {
      saves.push(value)
      stored = { defaultModel: value }
    },
    atlasGetRuntimeModelConfig: async (_team: string, runtimeId: string) => ({
      options: [
        {
          id: 'model',
          kind: 'model',
          name: 'Model',
          currentValue: '',
          options:
            runtimeId === 'rt-codex'
              ? [{ value: 'gpt-6.3', name: 'GPT-6.3' }]
              : [{ value: 'sonnet', name: 'Claude Sonnet 5.5' }],
        },
      ],
    }),
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { DefaultModelPicker } = await import('./DefaultModelPicker')

const rows = [
  { runtimeId: 'rt-claude', label: 'Claude Code', detail: '', logo: null },
  { runtimeId: 'rt-codex', label: 'Codex', detail: '', logo: null },
]

async function show(run: (node: HTMLElement) => Promise<void>) {
  const node = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(node)

  dom.document.body.append(node as never)
  try {
    await act(async () => root.render(<DefaultModelPicker teamId="team" rows={rows} />))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
    await run(node)
  } finally {
    await act(async () => root.unmount())
    node.remove()
    queryClient.clear()
  }
}

const select = (node: HTMLElement) =>
  node.querySelector<HTMLSelectElement>('select[aria-label="Default model for new Bots"]')

test('a server without the setting shows nothing', async () => {
  stored = null
  try {
    await show(async (node) => assert.equal(node.textContent, ''))
  } finally {
    stored = { defaultModel: null }
  }
})

test('an administrator picks a connection and one of its models, or clears it', async () => {
  saves.length = 0
  await show(async (node) => {
    const picker = select(node)

    assert.ok(picker)
    assert.deepEqual(
      [...picker.options].map((option) => option.textContent),
      ['No default', 'Claude Code · Claude Sonnet 5.5', 'Codex · GPT-6.3'],
    )
    assert.match(node.textContent ?? '', /applies to the whole team/u)
    picker.value = picker.options[2]!.value
    await act(async () => picker.dispatchEvent(new dom.Event('change', { bubbles: true }) as never))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
    assert.deepEqual(saves, [{ runtimeId: 'rt-codex', model: 'gpt-6.3' }])
    assert.equal(select(node)?.value, picker.options[2]!.value)
    picker.value = 'none'
    await act(async () => picker.dispatchEvent(new dom.Event('change', { bubbles: true }) as never))
    assert.deepEqual(saves.at(-1), null)
  })
})

test('a member sees the default but cannot change it', async () => {
  role = 'EDITOR'
  stored = { defaultModel: { runtimeId: 'rt-codex', model: 'gpt-6.3' } }
  try {
    await show(async (node) => {
      assert.equal(select(node)?.disabled, true)
      assert.equal(select(node)?.selectedOptions[0]?.textContent, 'Codex · GPT-6.3')
      assert.match(node.textContent ?? '', /Only a team administrator/u)
    })
  } finally {
    role = 'ADMINISTRATOR'
    stored = { defaultModel: null }
  }
})
