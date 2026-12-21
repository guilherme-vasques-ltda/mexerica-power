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
let userId = 'ana'
let stored: unknown = { defaultModel: null }
let pendingRead: Promise<unknown> | undefined
const saves: unknown[] = []
const reads: string[] = []
let catalog: 'models' | 'empty' | 'error' | 'replacement' = 'models'

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: userId }) }))
mock.module('../../components/ui/select', () => ({
  AppSelect: (props: {
    value: string
    options: AppSelectOption[]
    disabled?: boolean
    ariaLabel?: string
    placeholder?: string
    onValueChange: (value: string) => void
  }) => (
    <select
      aria-label={props.ariaLabel}
      value={props.value}
      disabled={props.disabled}
      onChange={(event) => props.onValueChange(event.target.value)}
    >
      {!props.options.some((option) => option.value === props.value) && (
        <option value={props.value} disabled>
          {props.placeholder}
        </option>
      )}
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
    atlasListTeamMembers: async () => [
      { id: 'ana', role },
      { id: 'bia', role: 'EDITOR' },
    ],
    mexericaTeamDefaultModel: async (team: string) =>
      team === 'team' ? (pendingRead ?? stored) : { defaultModel: null },
    mexericaSaveTeamDefaultModel: async (team: string, value: unknown) => {
      assert.equal(team, 'team')
      saves.push(value)
      stored = { defaultModel: value }
    },
    atlasGetRuntimeModelConfig: async (_team: string, runtimeId: string) => {
      reads.push(runtimeId)
      if (catalog === 'empty') return { status: 'dormant', options: [] }
      if (catalog === 'error') return { status: 'dormant', reason: 'undiscovered', options: [] }

      return {
        status: 'dormant',
        options: [
          {
            id: 'model',
            kind: 'model',
            name: 'Model',
            currentValue: '',
            options:
              runtimeId === 'rt-codex' && catalog === 'replacement'
                ? [{ value: 'replacement', name: 'Replacement model' }]
                : runtimeId === 'rt-codex'
                  ? [{ value: 'gpt-6.3', name: 'GPT-6.3' }]
                  : [{ value: 'sonnet', name: 'Claude Sonnet 5.5' }],
          },
        ],
      }
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { DefaultModelPicker } = await import('./DefaultModelPicker')

const rows = [
  { runtimeId: 'rt-claude', label: 'Claude Code', detail: '', logo: null, eligibility: 'ready' },
  { runtimeId: 'rt-codex', label: 'Codex', detail: '', logo: null, eligibility: 'ready' },
] satisfies Parameters<typeof DefaultModelPicker>[0]['rows']

const unavailable = rows.map((row) => ({ ...row, eligibility: 'unavailable' as const }))
const mixed = [{ ...rows[0]!, eligibility: 'unavailable' as const }, rows[1]!]

async function show(
  run: (node: HTMLElement, render: () => Promise<void>) => Promise<void>,
  displayRows: Parameters<typeof DefaultModelPicker>[0]['rows'] = rows,
  teamId = 'team',
) {
  const node = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(node)
  const render = async () => {
    await act(async () => root.render(<DefaultModelPicker teamId={teamId} rows={displayRows} />))
    await tick()
  }

  dom.document.body.append(node as never)
  try {
    await render()
    await run(node, render)
  } finally {
    await act(async () => root.unmount())
    node.remove()
    queryClient.clear()
  }
}

const tick = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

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
    assert.match(node.textContent ?? '', /created on that connection, for the whole team/u)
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
      assert.equal(select(node), null)
      assert.match(node.textContent ?? '', /Codex · GPT-6\.3/u)
      assert.match(node.textContent ?? '', /Only a team administrator/u)
      assert.equal(node.querySelector('button'), null)
    })
  } finally {
    role = 'ADMINISTRATOR'
    stored = { defaultModel: null }
  }
})

test('only eligible connections are asked for models, regardless of their advertised catalogs', async () => {
  reads.length = 0
  await show(async (node) => {
    assert.deepEqual(reads, ['rt-codex'])
    assert.deepEqual(
      [...select(node)!.options].map((option) => option.textContent),
      ['No default', 'Codex · GPT-6.3'],
    )
  }, mixed)
})

test('loading, failed, unavailable and empty catalogs are not presented as an interactive selector', async () => {
  for (const [state, displayRows, expected] of [
    ['models', unavailable, /No connection is available/u],
    ['models', [{ ...rows[0]!, eligibility: 'loading' }], /Loading…/u],
    ['empty', mixed, /did not list any models/u],
    ['error', mixed, /Could not load models/u],
  ] as const) {
    catalog = state
    try {
      await show(
        async (node) => {
          assert.equal(select(node), null)
          assert.match(node.querySelector('[role="status"]')?.textContent ?? '', expected)
          assert.equal(
            node.querySelector('button')?.textContent,
            state !== 'models' ? 'Try again' : undefined,
          )
        },
        [...displayRows],
      )
    } finally {
      catalog = 'models'
    }
  }
})

test('a saved default is read again after remount, isolated to its own team and clearable while offline', async () => {
  saves.length = 0
  await show(async (node) => {
    const picker = select(node)!

    picker.value = picker.options[2]!.value
    await act(async () => picker.dispatchEvent(new dom.Event('change', { bubbles: true }) as never))
  })
  await show(
    async (node) => {
      assert.equal(select(node)?.selectedOptions[0]?.textContent, 'No default')
    },
    rows,
    'other team',
  )
  await show(async (node) => {
    assert.equal(select(node)?.selectedOptions[0]?.textContent, 'Codex · GPT-6.3')
  })
  await show(async (node) => {
    assert.equal(select(node), null)
    assert.match(node.textContent ?? '', /gpt-6\.3/u)
    const clear = node.querySelector('button')

    assert.equal(clear?.textContent, 'Clear default')
    await act(async () => clear?.click())
    assert.deepEqual(saves, [{ runtimeId: 'rt-codex', model: 'gpt-6.3' }, null])
  }, unavailable)
})

test('a changed or cleared default cannot be edited from cached data while refreshing', async () => {
  const original = { runtimeId: 'rt-codex', model: 'gpt-6.3' }
  const changed = { runtimeId: 'rt-claude', model: 'sonnet' }

  saves.length = 0
  try {
    for (const next of [changed, null]) {
      stored = { defaultModel: original }
      await show(async (node) => {
        const read = Promise.withResolvers<unknown>()

        assert.equal(select(node)?.selectedOptions[0]?.textContent, 'Codex · GPT-6.3')
        pendingRead = read.promise
        await act(async () => {
          void queryClient.invalidateQueries({ queryKey: queryKeys.teamDefaultModels('team') })
        })
        await tick()
        assert.equal(select(node), null)
        assert.equal(node.querySelector('button'), null)
        assert.match(node.querySelector('[role="status"]')?.textContent ?? '', /Loading/u)
        stored = { defaultModel: next }
        await act(async () => read.resolve(stored))
        await tick()
        assert.equal(
          select(node)?.selectedOptions[0]?.textContent,
          next ? 'Claude Code · Claude Sonnet 5.5' : 'No default',
        )
        pendingRead = undefined
      })
    }
    assert.deepEqual(saves, [])
  } finally {
    stored = { defaultModel: null }
    pendingRead = undefined
  }
})

test('a missing saved model is shown as unconfirmed and never replaced by another offer', async () => {
  saves.length = 0
  stored = { defaultModel: { runtimeId: 'rt-codex', model: 'gpt-6.3' } }
  catalog = 'replacement'
  try {
    await show(async (node) => {
      const picker = select(node)

      assert.ok(picker)
      assert.equal(picker.selectedOptions[0]?.textContent, 'gpt-6.3')
      assert.equal(picker.selectedOptions[0]?.disabled, true)
      assert.match(node.querySelector('[role="status"]')?.textContent ?? '', /Model not confirmed/u)
      assert.deepEqual(
        [...picker.options]
          .filter((option) => !option.disabled)
          .map((option) => option.textContent),
        ['No default', 'Codex · Replacement model'],
      )
      assert.deepEqual(saves, [])
    }, mixed)
  } finally {
    stored = { defaultModel: null }
    catalog = 'models'
  }
})

test('switching accounts on the same team ignores the old account’s pending setting response', async () => {
  const oldRead = Promise.withResolvers<unknown>()
  const currentRead = Promise.withResolvers<unknown>()

  stored = { defaultModel: { runtimeId: 'rt-codex', model: 'gpt-6.3' } }
  try {
    await show(async (node, render) => {
      assert.equal(select(node)?.selectedOptions[0]?.textContent, 'Codex · GPT-6.3')
      pendingRead = oldRead.promise
      await act(async () => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.teamDefaultModels('team') })
      })
      await tick()
      userId = 'bia'
      pendingRead = currentRead.promise
      await render()
      assert.doesNotMatch(node.textContent ?? '', /GPT-6\.3|gpt-6\.3/u)
      await act(async () => oldRead.resolve(stored))
      await tick()
      assert.doesNotMatch(node.textContent ?? '', /GPT-6\.3|gpt-6\.3/u)
      await act(async () => currentRead.resolve({ defaultModel: null }))
      await tick()
      assert.match(node.textContent ?? '', /No default/u)
      assert.match(node.textContent ?? '', /Only a team administrator/u)
      assert.equal(select(node), null)
    })
  } finally {
    userId = 'ana'
    stored = { defaultModel: null }
    pendingRead = undefined
  }
})
