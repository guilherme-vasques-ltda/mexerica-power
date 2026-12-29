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
let pendingSave: Promise<unknown> | undefined
let pendingCatalog: Promise<unknown> | undefined
let epoch = 1
let changed: ((epoch: number) => void) | undefined
let readState = 'ready'
const notifications: unknown[] = []
const saves: unknown[] = []
const reads: string[] = []
const openings: number[] = []
let catalog: 'models' | 'empty' | 'error' | 'replacement' | 'retired' = 'models'
let inventoryRead: () => Promise<unknown[]> = async () => []

mock.module('../../api.ts', () => ({
  api: { atlasListRuntimeInstances: () => inventoryRead(), atlasListRuntimeQuotas: async () => [] },
}))
mock.module('./state', () => ({ useLegacyAiLinks: () => ({ data: [] }) }))
mock.module('../../components/agent/panel/icons', () => ({ AgentProviderIcon: () => null }))
mock.module('../../hooks/useLocalRuntimeState', () => ({ useLocalRuntimeState: () => null }))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: userId }) }))
mock.module('../../components/ui/toast', () => ({
  toast: {
    apiError: (...args: unknown[]) => notifications.push(args),
    error: (...args: unknown[]) => notifications.push(args),
  },
}))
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
    mexericaSharedTaskEpoch: async () => epoch,
    onMexericaSharedTaskScope: (listener: typeof changed) => {
      changed = listener

      return () => {
        changed = undefined
      }
    },
    mexericaTeamDefaultModel: async (scope: { teamId: string; userId: string; epoch: number }) => {
      assert.equal(scope.epoch, epoch)
      assert.equal(scope.userId, userId)
      openings.push(scope.epoch)
      const admin = userId === 'ana' && role === 'ADMINISTRATOR'
      const raw = (
        scope.teamId === 'team' ? await (pendingRead ?? stored) : { defaultModel: null }
      ) as { defaultModel: unknown } | null

      if (readState !== 'ready') return { state: readState }

      return raw ? { state: 'ready', admin, value: raw.defaultModel } : { state: 'unsupported' }
    },
    mexericaSaveTeamDefaultModel: async (
      scope: { teamId: string; epoch: number },
      value: unknown,
    ) => {
      assert.equal(scope.teamId, 'team')
      assert.equal(scope.epoch, epoch)
      saves.push(value)
      if (pendingSave) return pendingSave
      stored = { defaultModel: value }

      return { state: 'ready' }
    },
    mexericaDefaultModelCatalog: async (_scope: unknown, runtimeId: string) => {
      reads.push(runtimeId)
      if (pendingCatalog) return pendingCatalog
      if (catalog === 'empty') return { state: 'ready', available: true, models: [] }
      if (catalog === 'error') return { state: 'failed' }
      if (catalog === 'retired')
        return {
          state: 'ready',
          available: true,
          models:
            runtimeId === 'rt-codex'
              ? [
                  { value: 'gpt-5.4', name: 'GPT-5.4' },
                  { value: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' },
                ]
              : [{ value: 'sonnet', name: 'Claude Sonnet 5.5' }],
        }

      return {
        state: 'ready',
        available: true,
        models:
          runtimeId === 'rt-codex' && catalog === 'replacement'
            ? [{ value: 'replacement', name: 'Replacement model' }]
            : runtimeId === 'rt-codex'
              ? [{ value: 'gpt-6.3', name: 'GPT-6.3' }]
              : [{ value: 'sonnet', name: 'Claude Sonnet 5.5' }],
      }
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { DefaultModelPicker } = await import('./DefaultModelPicker')
const { useConnectionRows } = await import('./useConnectionRows')
const { indexCatalog } = await import('../model-catalog/match')

function InventoryPicker() {
  const inventory = useConnectionRows({
    teamId: 'team',
    here: { userId, deviceId: 'here' },
    profiles: [],
    eligibility: () => 'ready',
    subscriptions: true,
    open: () => {},
  })

  return <DefaultModelPicker teamId="team" {...inventory} />
}

const rows = [
  { runtimeId: 'rt-claude', label: 'Claude Code', detail: '', logo: null, eligibility: 'ready' },
  { runtimeId: 'rt-codex', label: 'Codex', detail: '', logo: null, eligibility: 'ready' },
] satisfies Parameters<typeof DefaultModelPicker>[0]['rows']

const unavailable = rows.map((row) => ({ ...row, eligibility: 'unavailable' as const }))
const mixed = [{ ...rows[0]!, eligibility: 'unavailable' as const }, rows[1]!]

async function show(
  run: (node: HTMLElement, render: (team?: string) => Promise<void>) => Promise<void>,
  displayRows: Parameters<typeof DefaultModelPicker>[0]['rows'] = rows,
  teamId = 'team',
  withInventory = false,
) {
  const node = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(node)
  const render = async (team = teamId) => {
    await act(async () =>
      root.render(
        withInventory ? (
          <InventoryPicker />
        ) : (
          <DefaultModelPicker teamId={team} rows={displayRows} />
        ),
      ),
    )
    await tick()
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
  node.querySelector<HTMLSelectElement>('select[aria-label="Default model for new Agents"]')

test('subscription inventory distinguishes pending, failed, retry and a confirmed empty result', async () => {
  const pending = Promise.withResolvers<unknown[]>()

  inventoryRead = () => pending.promise
  queryClient.setQueryDefaults(queryKeys.runtimeInstances('team'), { retry: false })
  try {
    await show(
      async (node) => {
        assert.match(node.textContent ?? '', /Loading/u)
        assert.doesNotMatch(node.textContent ?? '', /No AI connected/u)
        await act(async () => pending.reject(new Error('offline')))
        await tick()
        assert.match(node.textContent ?? '', /Could not load models/u)
        assert.doesNotMatch(node.textContent ?? '', /No AI connected/u)
        inventoryRead = async () => [
          {
            id: 'rt-codex',
            kind: 'local',
            status: 'active',
            provider: 'codex',
            local: { signedIn: true, online: true, ownerUserId: userId, deviceId: 'here' },
          },
        ]
        assert.equal(node.querySelector('button')?.textContent, 'Try again')
        await act(async () => node.querySelector('button')?.click())
        await tick()
        await tick()
        assert.ok(select(node))
        inventoryRead = async () => []
        await act(async () =>
          queryClient.invalidateQueries({ queryKey: queryKeys.runtimeInstances('team') }),
        )
        await tick()
        assert.match(node.textContent ?? '', /No AI connected/u)
      },
      [],
      'team',
      true,
    )
  } finally {
    inventoryRead = async () => []
  }
})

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
    const refreshed = select(node)!

    refreshed.value = 'none'
    await act(async () =>
      refreshed.dispatchEvent(new dom.Event('change', { bubbles: true }) as never),
    )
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
    assert.doesNotMatch(node.textContent ?? '', /gpt-6\.3/iu)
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
          void queryClient.invalidateQueries({ queryKey: queryKeys.team('team') })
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
      assert.equal(picker.selectedOptions[0]?.textContent, 'Select model')
      assert.doesNotMatch(node.textContent ?? '', /gpt-6\.3/iu)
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
        void queryClient.invalidateQueries({ queryKey: queryKeys.team('team') })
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

test('a refusal replaces the cached value and stops catalog reads; an outage is not a refusal', async () => {
  stored = { defaultModel: { runtimeId: 'rt-codex', model: 'gpt-6.3' } }
  try {
    await show(async (node) => {
      assert.equal(select(node)?.selectedOptions[0]?.textContent, 'Codex · GPT-6.3')
      for (const state of ['denied', 'failed']) {
        readState = state
        await act(async () => queryClient.invalidateQueries({ queryKey: queryKeys.team('team') }))
        await tick()
        reads.length = 0
        assert.equal(select(node), null)
        assert.doesNotMatch(node.textContent ?? '', /gpt-6\.3|Clear default|No default/iu)
        assert.match(
          node.textContent ?? '',
          state === 'denied' ? /do not have access/u : /Could not load this setting/u,
        )
        await act(async () => queryClient.refetchQueries())
        await tick()
        assert.deepEqual(reads, [])
        assert.doesNotMatch(
          JSON.stringify(queryClient.getQueriesData({ type: 'active' })),
          /gpt-6\.3/iu,
        )
      }
    })
  } finally {
    readState = 'ready'
    stored = { defaultModel: null }
  }
})

test('an old save cannot notify or refresh the view after A → B → A', async () => {
  const old = Promise.withResolvers<unknown>()

  pendingSave = old.promise
  try {
    await show(async (node, render) => {
      const picker = select(node)!

      picker.value = picker.options[1]!.value
      await act(async () =>
        picker.dispatchEvent(new dom.Event('change', { bubbles: true }) as never),
      )
      await act(async () => {
        changed?.(++epoch)
        changed?.(++epoch)
      })
      assert.equal(select(node), null)
      userId = 'bia'
      await render()
      userId = 'ana'
      await render()
      assert.equal(select(node)?.selectedOptions[0]?.textContent, 'No default')
      reads.length = 0
      await act(async () => old.resolve({ state: 'failed' }))
      await tick()
      assert.deepEqual(notifications, [])
      assert.deepEqual(reads, [])
    })
  } finally {
    userId = 'ana'
    pendingSave = undefined
  }
})

test('renewing the same account starts a fresh visit and never renders the earlier reply', async () => {
  const old = Promise.withResolvers<unknown>()

  pendingRead = old.promise
  try {
    await show(async (node) => {
      openings.length = 0
      pendingRead = undefined
      await act(async () => changed?.(++epoch))
      await tick()
      await tick()
      assert.deepEqual(openings, [epoch])
      assert.equal(select(node)?.selectedOptions[0]?.textContent, 'No default')
      await act(async () =>
        old.resolve({ defaultModel: { runtimeId: 'rt-codex', model: 'gpt-6.3' } }),
      )
      await tick()
      assert.equal(select(node)?.selectedOptions[0]?.textContent, 'No default')
    })
  } finally {
    pendingRead = undefined
  }
})

test('a catalog refresh withdraws its old choice while keeping an authorized clear', async () => {
  const next = Promise.withResolvers<unknown>()

  stored = { defaultModel: { runtimeId: 'rt-codex', model: 'gpt-6.3' } }
  try {
    await show(async (node) => {
      assert.equal(select(node)?.selectedOptions[0]?.textContent, 'Codex · GPT-6.3')
      pendingCatalog = next.promise
      await act(async () => {
        void queryClient.refetchQueries({ predicate: (q) => q.queryKey.includes('catalog') })
      })
      await tick()
      assert.equal(select(node), null)
      assert.doesNotMatch(node.textContent ?? '', /gpt-6\.3/iu)
      assert.equal(node.querySelector('button')?.textContent, 'Clear default')
      await act(async () => next.resolve({ state: 'denied' }))
      await tick()
      assert.doesNotMatch(node.textContent ?? '', /gpt-6\.3/iu)
      assert.equal(select(node), null)
      assert.doesNotMatch(
        JSON.stringify(queryClient.getQueriesData({ type: 'active' })),
        /gpt-6\.3/iu,
      )
    }, mixed)
  } finally {
    pendingCatalog = undefined
    stored = { defaultModel: null }
  }
})

test('a refused save removes the previous choice until a new authorized read', async () => {
  stored = { defaultModel: { runtimeId: 'rt-codex', model: 'gpt-6.3' } }
  pendingSave = Promise.resolve({ state: 'denied' })
  try {
    await show(async (node) => {
      const picker = select(node)!

      picker.value = 'none'
      await act(async () =>
        picker.dispatchEvent(new dom.Event('change', { bubbles: true }) as never),
      )
      await tick()
      assert.equal(select(node), null)
      assert.doesNotMatch(node.textContent ?? '', /gpt-6\.3|No default/iu)
      assert.match(node.textContent ?? '', /do not have access/u)
      await act(async () => node.querySelector('button')?.click())
      await tick()
      await tick()
      assert.equal(select(node)?.selectedOptions[0]?.textContent, 'Codex · GPT-6.3')
    })
  } finally {
    stored = { defaultModel: null }
    pendingSave = undefined
  }
})

test('returning to the same team does not reuse its previous pending read or role', async () => {
  const old = Promise.withResolvers<unknown>()

  pendingRead = old.promise
  try {
    await show(async (node, render) => {
      assert.equal(select(node), null)
      await render('another team')
      assert.ok(select(node))
      role = 'EDITOR'
      pendingRead = undefined
      await render('team')
      await act(async () =>
        old.resolve({ defaultModel: { runtimeId: 'rt-codex', model: 'gpt-6.3' } }),
      )
      await tick()
      assert.equal(select(node), null)
      assert.match(node.textContent ?? '', /Only a team administrator/u)
      assert.doesNotMatch(node.textContent ?? '', /GPT-6\.3/iu)
    })
  } finally {
    pendingRead = undefined
    role = 'ADMINISTRATOR'
  }
})

test('a late successful refresh cannot undo a newer refusal in the same visit', async () => {
  const old = Promise.withResolvers<unknown>()
  const refresh = () => queryClient.refetchQueries({ queryKey: queryKeys.team('team') })

  try {
    await show(async (node) => {
      assert.ok(select(node))
      pendingRead = old.promise
      await act(async () => {
        void refresh()
      })
      await tick()
      assert.equal(select(node), null)
      pendingRead = undefined
      readState = 'denied'
      await act(refresh)
      await tick()
      assert.match(node.textContent ?? '', /do not have access/u)
      readState = 'ready'
      await act(async () =>
        old.resolve({ defaultModel: { runtimeId: 'rt-codex', model: 'gpt-6.3' } }),
      )
      await tick()
      assert.equal(select(node), null)
      assert.match(node.textContent ?? '', /do not have access/u)
      assert.doesNotMatch(node.textContent ?? '', /GPT-6\.3|Clear default|No default/iu)
    })
  } finally {
    pendingRead = undefined
    readState = 'ready'
  }
})

test('a retired default is only announced to administrators, and only their click saves the successor', async () => {
  const publicModel = (name: string, successors?: string[]) => ({
    id: `openai/${name}`,
    provider: 'openai',
    name,
    isNew: false,
    retired: Boolean(successors),
    successors: successors ?? [],
  })
  const lists = () =>
    queryClient.setQueryData(
      queryKeys.modelCatalog('team'),
      indexCatalog([publicModel('gpt-5-4', ['openai/gpt-6-2-sol']), publicModel('gpt-6-2-sol')]),
    )
  const successorButton = (node: HTMLElement) =>
    [...node.querySelectorAll('button')].find((button) => button.textContent === 'Use GPT-6.2 Sol')

  catalog = 'retired'
  stored = { defaultModel: { runtimeId: 'rt-codex', model: 'gpt-5.4' } }
  saves.length = 0
  try {
    role = 'EDITOR'
    lists()
    await show(async (node) => {
      assert.doesNotMatch(node.textContent ?? '', /public model lists/u)
      assert.equal(successorButton(node), undefined)
    })
    role = 'ADMINISTRATOR'
    lists()
    await show(async (node) => {
      assert.match(node.textContent ?? '', /GPT-5\.4 is no longer in the public model lists/u)
      assert.equal(select(node)?.selectedOptions[0]?.textContent, 'Codex · GPT-5.4')
      assert.deepEqual(saves, [])
      await act(async () => successorButton(node)?.click())
      await tick()
      await tick()
      assert.deepEqual(saves, [{ runtimeId: 'rt-codex', model: 'gpt-6.2-sol' }])
      assert.equal(select(node)?.selectedOptions[0]?.textContent, 'Codex · GPT-6.2 Sol')
      assert.doesNotMatch(node.textContent ?? '', /public model lists/u)
    })
  } finally {
    catalog = 'models'
    role = 'ADMINISTRATOR'
    stored = { defaultModel: null }
  }
})
