import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createRef } from 'react'

import type {
  SessionConfigOption,
  SessionConfigPick,
  SessionConfigState,
} from '../../api/session-config-types'
import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'
import type { RuntimeInstance } from '../../types/runtime'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const shellListeners = new Set<(action: string) => void>()
const reads: string[] = []
const claudeModels: SessionConfigState = {
  status: 'ready',
  options: [
    {
      id: 'model',
      name: 'Model',
      kind: 'model',
      currentValue: 'luna',
      options: [
        { value: 'luna', name: 'Luna' },
        { value: 'vega', name: 'Vega' },
      ],
    },
    {
      id: 'effort',
      name: 'Effort',
      kind: 'effort',
      currentValue: 'low',
      options: [
        { value: 'low', name: 'Low' },
        { value: 'high', name: 'High' },
      ],
    },
  ],
}

Object.assign(dom, {
  api: {
    atlasGetRuntimeModelConfig: (_teamId: string, runtimeId: string, pick: SessionConfigPick) => {
      reads.push(`${runtimeId}:${JSON.stringify(pick)}`)
      const [model, effort] = claudeModels.options

      return Promise.resolve({
        ...claudeModels,
        options: [
          { ...model, currentValue: pick.model ?? model!.currentValue },
          { ...effort, currentValue: pick.effort ?? effort!.currentValue },
        ],
      })
    },
    localRuntimeRefreshModels: () => Promise.reject(new Error('no local runtime in tests')),
    onAppShortcut: (listener: (action: string) => void) => {
      shellListeners.add(listener)

      return () => shellListeners.delete(listener)
    },
  },
})

mock.module('../../hooks/useLocalRuntimeState', () => ({ useLocalRuntimeState: () => null }))
mock.module('../connect-ai/state', () => ({
  useConnectAiLinks: () => [],
  useConnectAiCard: () => {},
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { indexCatalog } = await import('../model-catalog/match')
const { agentSetup } = await import('../../views/onboarding/setup/agentSetupStore')
const { ChatPickerColumns } = await import('./ChatPickerColumns')
const { ChatModelChoices } = await import('./ChatModelChoices')
const { resetFavoritesForTest } = await import('./modelFavorites')
const { numberShortcutsClaimed } = await import('./modelNumberShortcut')
const { heldEnginePick, resetEnginePicksForTest } = await import('./pendingEnginePick')

const agent = (
  id: string,
  provider: string,
  deviceId: string,
  deviceLabel: string,
): RuntimeInstance => ({
  id,
  provider: provider as RuntimeInstance['provider'],
  label: id,
  status: 'active',
  kind: 'local',
  createdAt: '2026-12-01T00:00:00Z',
  local: { ownerUserId: 'user-1', deviceId, deviceLabel },
})

const model: SessionConfigOption = {
  id: 'model',
  name: 'Model',
  kind: 'model',
  currentValue: 'sol',
  options: [
    { value: 'astra', name: 'Astra' },
    { value: 'sol', name: 'Sol' },
    { value: 'terra', name: 'Terra' },
  ],
}
const effort: SessionConfigOption = {
  id: 'effort',
  name: 'Effort',
  kind: 'effort',
  currentValue: 'medium',
  options: [
    { value: 'default', name: 'Default', description: 'high' },
    { value: 'low', name: 'Low' },
    { value: 'medium', name: 'Medium' },
    { value: 'high', name: 'High' },
  ],
}

async function mount(
  overrides: Partial<RuntimeControl> = {},
  modelChoice: SessionConfigOption = model,
  prepare?: () => void,
) {
  localStorage.clear()
  prepare?.()
  resetFavoritesForTest()
  resetEnginePicksForTest()
  reads.length = 0
  const steps: string[] = []
  const control: RuntimeControl = {
    teamId: 'team-1',
    sessionId: 'chat-1',
    value: { id: 'codex-laptop', provider: 'codex', label: 'Codex' },
    options: [
      agent('codex-laptop', 'codex', 'laptop', 'Work laptop'),
      agent('claude-laptop', 'claude-code', 'laptop', 'Work laptop'),
      agent('claude-desktop', 'claude-code', 'desktop', 'Home desktop'),
    ],
    onSelect: (id) => steps.push(`move:${id}`),
    ...overrides,
  }
  const container = dom.document.createElement('div')

  dom.document.body.replaceChildren(container as never)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      <ChatPickerColumns
        engine={{ control, onOpen: () => steps.push('runtimes') }}
        model={modelChoice}
        effort={effort}
        blocked={false}
        onSelect={(value, level) => steps.push([`model:${value}`, level].filter(Boolean).join('/'))}
        onSelectEffort={(id, value) => steps.push(`${id}:${value}`)}
        searchRef={createRef()}
        teamId="team-1"
        close={() => steps.push('close')}
      />,
    ),
  )
  const body = dom.document.body
  const rail = () =>
    [...body.querySelectorAll('[role="toolbar"] button')].map((button) => [
      button.getAttribute('aria-label'),
      button.getAttribute('aria-pressed'),
    ])
  const press = async (selector: string, text?: string) => {
    const target = [...body.querySelectorAll<HTMLElement>(selector)].find(
      (element) =>
        text === undefined ||
        element.textContent?.includes(text) ||
        element.getAttribute('aria-label') === text,
    )

    assert.ok(target, `${selector} ${text ?? ''}`)
    await act(() => target.click())
  }

  const search = async (value: string) => {
    const input = body.querySelector<HTMLInputElement>('input[aria-label="Search models"]')
    const setValue = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

    assert.ok(input && setValue)
    await act(async () => {
      input.focus()
      setValue.call(input, value)
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
  }

  return {
    steps,
    body,
    rail,
    press,
    search,
    unmount: () => act(() => root.unmount()),
  }
}

test('the rail offers favorites, each engine with the chat one marked, and connecting another', async () => {
  const view = await mount()

  assert.deepEqual(view.rail(), [
    ['Favorites', 'false'],
    ['Claude Code', 'false'],
    ['Codex (current)', 'true'],
    ['Connect another engine', null],
  ])
  assert.ok(view.body.querySelector('[role="toolbar"] [aria-current="true"]'))
  await view.press('[role="toolbar"] button', 'Connect another engine')
  assert.deepEqual(view.steps, ['close'])
  assert.deepEqual(agentSetup.current(), { kind: 'local', teamId: 'team-1' })
  await view.unmount()
  agentSetup.close()
})

test('in a browser, connecting another engine adds a computer', async () => {
  const page = globalThis as { mexericaNoComputer?: boolean }
  const view = await mount()

  page.mexericaNoComputer = true
  try {
    await view.press('[role="toolbar"] button', 'Connect another engine')
    assert.deepEqual(agentSetup.current(), { kind: 'runtime', teamId: 'team-1' })
  } finally {
    delete page.mexericaNoComputer
    agentSetup.close()
    await view.unmount()
  }
})

test('the models carry ⌘ numbers and stars, and the effort column checks the running level', async () => {
  const view = await mount()
  const options = [...view.body.querySelectorAll('[role="option"]')]

  assert.deepEqual(
    options.map((option) => option.querySelector('.truncate .truncate')?.textContent),
    ['Astra', 'Sol', 'Terra'],
  )
  assert.equal(options.filter((option) => option.querySelector('kbd')).length, 3)
  const radios = [...view.body.querySelectorAll('[role="radio"]')]

  assert.deepEqual(
    radios.map((radio) => [radio.textContent, radio.getAttribute('aria-checked')]),
    [
      ['Low', 'false'],
      ['Medium', 'true'],
      ['HighDefault', 'false'],
    ],
  )
  await view.press('[role="radio"]', 'Low')
  await settle()
  assert.deepEqual(view.steps, [])
  await view.press('button', 'Apply')
  assert.deepEqual(view.steps, ['effort:low', 'close'])
  await view.unmount()
})

test('picking the model already shown applies it, and nothing picked applies nothing', async () => {
  const view = await mount()
  const apply = () =>
    [...view.body.querySelectorAll('button')].find((button) => button.textContent === 'Apply')

  assert.equal(apply()?.disabled, true)
  await view.press('[role="option"]', 'Sol')
  await settle()
  assert.equal(apply()?.disabled, false)
  await view.press('button', 'Apply')
  assert.deepEqual(view.steps, ['model:sol'])
  await view.unmount()
})

test('the open list claims ⌘1…⌘9 from the app and picks by position', async () => {
  const view = await mount()

  assert.equal(numberShortcutsClaimed(), true)
  await act(() => {
    for (const listener of shellListeners) listener('select-tab-3')
  })
  await settle()
  assert.deepEqual(view.steps, [])
  await view.press('button', 'Apply')
  assert.deepEqual(view.steps, ['model:terra'])
  await view.unmount()
  assert.equal(numberShortcutsClaimed(), false)
})

test('a starred model shows under favorites and stays starred', async () => {
  const view = await mount()

  await view.press('[role="toolbar"] button', 'Favorites')
  assert.match(view.body.textContent ?? '', /Star a model to keep it here/u)
  await view.press('[role="toolbar"] button', 'Codex (current)')
  await view.press('button[aria-label="Add to favorites"]')
  await view.press('[role="toolbar"] button', 'Favorites')
  assert.deepEqual(
    [...view.body.querySelectorAll('[role="option"]')].map(
      (option) => option.querySelector('.truncate .truncate')?.textContent,
    ),
    ['Astra'],
  )
  assert.ok(view.body.querySelector('button[aria-label="Remove from favorites"]'))
  assert.match(localStorage.getItem('mexerica.modelFavorites.v1') ?? '', /"astra"/u)
  await view.unmount()
})

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
const modelNames = (body: HTMLElement) =>
  [...body.querySelectorAll('[role="option"]')].map(
    (option) => option.querySelector('.truncate .truncate')?.textContent,
  )

test('another engine lists its models and effort at once, read from where it runs', async () => {
  const view = await mount()

  await view.press('[role="toolbar"] button', 'Claude Code')
  await settle()
  assert.equal(reads[0], 'claude-laptop:{}', 'read from the nearest computer, nothing picked yet')
  assert.deepEqual(modelNames(view.body as unknown as HTMLElement), ['Luna', 'Vega'])
  assert.deepEqual(
    [...view.body.querySelectorAll('[role="radio"]')].map((radio) => [
      radio.textContent,
      radio.getAttribute('aria-checked'),
    ]),
    [
      ['Low', 'true'],
      ['High', 'false'],
    ],
  )
  assert.match(view.body.textContent ?? '', /Where it runs.*Work laptop/u)
  assert.equal(view.body.querySelector('ul[aria-label="Where Claude Code runs"]'), null)
  assert.deepEqual(view.steps, [], 'looking at another engine moves nothing')
  await view.unmount()
})

test('picking a model on another engine moves the chat there with the model and effort picked', async () => {
  const view = await mount()

  await view.press('[role="toolbar"] button', 'Claude Code')
  await settle()
  await view.press('[role="radio"]', 'High')
  await settle()
  assert.equal(reads.at(-1), 'claude-laptop:{"effort":"high"}')
  await view.press('[role="option"]', 'Vega')
  await settle()
  assert.deepEqual(view.steps, [])
  await view.press('button', 'Apply')
  assert.deepEqual(view.steps, ['close', 'move:claude-laptop'])
  assert.deepEqual(heldEnginePick('chat-1')?.picks, { model: 'vega', effort: 'high' })
  assert.equal(heldEnginePick('chat-1')?.runtimeId, 'claude-laptop')
  await view.unmount()
})

test('where it runs is a detail: another computer can be chosen, and its models are read', async () => {
  const view = await mount()

  await view.press('[role="toolbar"] button', 'Claude Code')
  await settle()
  await view.press('button[aria-expanded]', 'Where it runs')
  const places = [
    ...view.body.querySelectorAll('ul[aria-label="Where Claude Code runs"] button'),
  ].map((button) => button.textContent)

  assert.deepEqual(places, ['Work laptop', 'Home desktopAnother computer'])
  await view.press('ul button', 'Home desktop')
  await settle()
  assert.equal(reads.at(-1), 'claude-desktop:{}')
  assert.deepEqual(view.steps, [], 'choosing the computer moves nothing')
  await view.press('[role="option"]', 'Luna')
  await settle()
  assert.deepEqual(view.steps, [])
  await view.press('button', 'Apply')
  assert.deepEqual(view.steps, ['close', 'move:claude-desktop'])
  await view.unmount()
})

test('while a move is in flight no model of another engine can be picked', async () => {
  const view = await mount({ selectDisabled: true })

  await view.press('[role="toolbar"] button', 'Claude Code')
  await settle()
  await view.press('[role="option"]', 'Vega')
  assert.deepEqual(view.steps, [])
  assert.equal(heldEnginePick('chat-1'), undefined)
  await view.unmount()
})

const vercelModel: SessionConfigOption = {
  id: 'model',
  name: 'Model',
  kind: 'model',
  currentValue: 'openrouter/anthropic/claude-opus',
  options: [
    { value: 'vercel-ai-gateway/openai/gpt-6', name: 'Vercel AI Gateway/openai/gpt-6' },
    { value: 'vercel-ai-gateway/zai/glm-5.3', name: 'Vercel AI Gateway/zai/glm-5.3' },
    {
      value: 'vercel-ai-gateway/deepseek/deepseek-v4.1-flash',
      name: 'Vercel AI Gateway/deepseek/deepseek-v4.1-flash',
    },
    { value: 'openrouter/anthropic/claude-opus', name: 'OpenRouter/anthropic/claude-opus' },
  ],
}
const optionName = (option: Element) =>
  option.querySelector('.truncate .truncate')?.textContent ??
  option.querySelector('.truncate')?.textContent
const modelGroups = (body: HTMLElement) =>
  [...body.querySelectorAll('[role="group"][aria-labelledby]')].map((group) => {
    const labelId = group.getAttribute('aria-labelledby')

    return {
      label: labelId ? dom.document.getElementById(labelId)?.textContent : undefined,
      items: [...group.querySelectorAll('[role="option"]')].map(optionName),
    }
  })

test('Vercel Token Pass models sit in their own group before the Vercel groups, once, with real values', async () => {
  const view = await mount({}, vercelModel)

  assert.deepEqual(modelGroups(view.body), [
    {
      label: 'Vercel Token Pass',
      items: ['zai/glm-5.3', 'deepseek/deepseek-v4.1-flash'],
    },
    { label: 'Vercel AI Gateway · OpenAI', items: ['openai/gpt-6'] },
    { label: 'OpenRouter · Anthropic', items: ['anthropic/claude-opus'] },
  ])
  const options = [...view.body.querySelectorAll('[role="option"]')]

  assert.equal(new Set(modelNames(view.body as unknown as HTMLElement)).size, options.length)
  assert.equal(options.filter((option) => option.querySelector('kbd')).length, options.length)
  await view.press('[role="option"]', 'zai/glm-5.3')
  await settle()
  assert.deepEqual(view.steps, [])
  await view.press('button', 'Apply')
  assert.deepEqual(view.steps, ['model:vercel-ai-gateway/zai/glm-5.3'])
  await view.unmount()
})

test('the search finds the Token Pass group by name and normal Vercel models only in their group', async () => {
  const view = await mount({}, vercelModel)

  await view.search('token pass')
  assert.deepEqual(modelGroups(view.body), [
    {
      label: 'Vercel Token Pass',
      items: ['zai/glm-5.3', 'deepseek/deepseek-v4.1-flash'],
    },
  ])
  await view.search('gpt-6')
  assert.deepEqual(modelGroups(view.body), [
    { label: 'Vercel AI Gateway · OpenAI', items: ['openai/gpt-6'] },
  ])
  await view.unmount()
})

test('the Vercel Token Pass grouping can be turned off and disappears without pass models', async () => {
  const off = await mount({}, vercelModel, () =>
    localStorage.setItem('mexerica.vercelTokenPass', 'off'),
  )

  assert.equal(
    modelGroups(off.body).some((group) => group.label === 'Vercel Token Pass'),
    false,
  )
  assert.deepEqual(off.steps, [])
  await off.unmount()
  const withoutPass = await mount(
    {},
    {
      ...vercelModel,
      options: vercelModel.options.filter(
        (choice) => !choice.value.includes('glm-5.3') && !choice.value.includes('deepseek'),
      ),
    },
  )

  assert.deepEqual(modelGroups(withoutPass.body), [
    { label: 'Vercel AI Gateway · OpenAI', items: ['openai/gpt-6'] },
    { label: 'OpenRouter · Anthropic', items: ['anthropic/claude-opus'] },
  ])
  await withoutPass.unmount()
})

test('the provider rail keeps the Token Pass inside the Vercel AI Gateway filter', async () => {
  localStorage.clear()
  resetFavoritesForTest()
  const container = dom.document.createElement('div')

  dom.document.body.replaceChildren(container as never)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      <ChatModelChoices
        model={vercelModel}
        blocked={false}
        onSelect={() => {}}
        searchRef={createRef()}
      />,
    ),
  )
  const body = dom.document.body
  const rail = () =>
    [...body.querySelectorAll('[role="group"][aria-label="Providers"] button')].map((button) =>
      button.getAttribute('aria-label'),
    )

  assert.deepEqual(rail(), ['All providers', 'Vercel AI Gateway', 'OpenRouter'])
  assert.deepEqual(modelGroups(body), [
    { label: 'Vercel Token Pass', items: ['zai/glm-5.3', 'deepseek/deepseek-v4.1-flash'] },
    { label: 'Vercel AI Gateway · OpenAI', items: ['openai/gpt-6'] },
    { label: 'OpenRouter · Anthropic', items: ['anthropic/claude-opus'] },
  ])
  const pressProvider = async (label: string) => {
    const button = [...body.querySelectorAll('button')].find(
      (item) => item.getAttribute('aria-label') === label,
    )

    assert.ok(button, label)
    await act(() => button.click())
  }

  await pressProvider('Vercel AI Gateway')
  assert.deepEqual(modelGroups(body), [
    { label: 'Vercel Token Pass', items: ['zai/glm-5.3', 'deepseek/deepseek-v4.1-flash'] },
    { label: 'OpenAI', items: ['openai/gpt-6'] },
  ])
  await pressProvider('OpenRouter')
  assert.deepEqual(modelGroups(body), [{ label: 'Anthropic', items: ['anthropic/claude-opus'] }])
  await act(() => root.unmount())
})

test('a new model says so, and a retired one leaves once its successor is offered', async () => {
  const publicModel = (name: string, over: object = {}) => ({
    id: `openai/${name}`,
    provider: 'openai',
    name,
    isNew: false,
    retired: false,
    successors: [],
    ...over,
  })
  const choices: SessionConfigOption = {
    ...model,
    currentValue: 'gpt-5.5',
    options: [
      { value: 'gpt-6.2-sol', name: 'GPT-6.2-Sol' },
      { value: 'gpt-5.5', name: 'GPT-5.5' },
      { value: 'gpt-5.4', name: 'GPT-5.4' },
      { value: 'gpt-4o-mini', name: 'GPT-4o mini' },
    ],
  }
  const successors = ['openai/gpt-6-2-sol']

  queryClient.setQueryData(
    queryKeys.modelCatalog('team-1'),
    indexCatalog([
      publicModel('gpt-6-2-sol', { isNew: true }),
      publicModel('gpt-5-5', { retired: true, successors }),
      publicModel('gpt-5-4', { retired: true, successors }),
      publicModel('gpt-4o-mini', { retired: true }),
    ]),
  )
  const view = await mount({}, choices)

  try {
    assert.deepEqual(
      [...view.body.querySelectorAll('[role="option"]')].map((row) => [
        row.querySelector('.truncate .truncate')?.textContent,
        row.textContent?.includes('New'),
      ]),
      [
        ['GPT-6.2 Sol', true],
        ['GPT-5.5', false],
        ['GPT-4o mini', false],
      ],
    )
    assert.deepEqual(view.steps, [])
  } finally {
    await view.unmount()
    queryClient.clear()
  }
})

test('model and effort stay local until applied together, switching views discards them', async () => {
  const view = await mount()

  try {
    await view.press('[role="option"]', 'Terra')
    await view.press('[role="radio"]', 'Low')
    await view.press('[role="toolbar"] button', 'Favorites')
    await view.press('[role="toolbar"] button', 'Codex (current)')
    assert.equal(
      view.body.querySelector('[role="radio"][aria-checked="true"]')?.textContent,
      'Medium',
    )
    await view.press('[role="option"]', 'Astra')
    await view.press('[role="radio"]', 'Low')
    assert.deepEqual(view.steps, [])
    await view.press('button', 'Apply')
    assert.deepEqual(view.steps, ['model:astra/low'])
  } finally {
    await view.unmount()
  }
})

const openCode: Partial<RuntimeControl> = {
  value: { id: 'opencode-laptop', provider: 'opencode', label: 'OpenCode' },
  options: [agent('opencode-laptop', 'opencode', 'laptop', 'Work laptop')],
}

test('inspect the selected model and navigate to another card without selecting a model', async () => {
  const offered: SessionConfigOption = {
    ...model,
    currentValue: 'openai/alpha',
    options: [
      { value: 'openai/alpha', name: 'Alpha' },
      { value: 'openrouter/openai/beta', name: 'Beta' },
    ],
  }
  const base = { provider: 'openai', isNew: false, retired: false, successors: [] }

  queryClient.setQueryData(
    queryKeys.modelCatalog('team-1'),
    indexCatalog([
      {
        ...base,
        id: 'openai/alpha',
        name: 'Alpha',
        contextWindow: 200_000,
        imageInput: true,
        prices: { direct: { input: 0, output: 2, cacheRead: 0 } },
      },
      { ...base, id: 'openai/beta', name: 'Beta', variablePrice: true },
    ]),
  )
  const view = await mount(openCode, offered)

  try {
    await view.press('button', 'Model details for Alpha')
    const details = view.body.querySelector('[role="dialog"]')

    assert.ok(details)
    assert.match(
      details.textContent ?? '',
      /Alpha.*Context window200,000 tokens.*Image inputYes.*Input0.*Output2.*Cache read0/u,
    )
    assert.deepEqual(view.steps, [])
    await act(() =>
      dom.document.activeElement?.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      ),
    )
    // A tap on the second option's details must work without highlighting or applying it first.
    const betaDetails = view.body.querySelector<HTMLButtonElement>(
      '[role="listbox"] button[aria-label="Model details for Beta"]',
    )

    assert.ok(betaDetails)
    assert.equal(betaDetails.closest('[role="option"]'), null)
    await act(() => {
      betaDetails.dispatchEvent(
        new dom.PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }),
      )
      betaDetails.dispatchEvent(
        new dom.PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }),
      )
      betaDetails.click()
    })
    assert.match(
      view.body.querySelector('[role="dialog"]')?.textContent ?? '',
      /Beta.*Variable price/u,
    )
    assert.deepEqual(view.steps, [])
    await act(() =>
      dom.document.activeElement?.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      ),
    )
    await view.search('Beta')
    const input = view.body.querySelector('input[aria-label="Search models"]')
    const searchDetails = [...view.body.querySelectorAll('button')]
      .filter((button) => !button.closest('[role="listbox"]'))
      .map((button) => button.getAttribute('aria-label'))
      .filter((label) => label?.startsWith('Model details for '))

    assert.deepEqual(searchDetails, ['Model details for Beta'])

    await act(() =>
      input?.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })),
    )
    await view.press('button', 'Model details for Beta')
    assert.match(
      view.body.querySelector('[role="dialog"]')?.textContent ?? '',
      /Beta.*Context windowNot reported.*Image inputNot reported.*Variable price/u,
    )
    assert.deepEqual(view.steps, [])
    const apply = [...view.body.querySelectorAll('button')].find(
      (item) => item.textContent === 'Apply',
    )

    assert.equal(apply?.disabled, true)
  } finally {
    await view.unmount()
    queryClient.removeQueries({ queryKey: queryKeys.modelCatalog('team-1') })
  }
})

async function detailsList() {
  let draws = 0
  const offered: SessionConfigOption = {
    ...model,
    currentValue: 'openai/alpha',
    options: [
      {
        value: 'openai/alpha',
        // Read once each time the list is drawn.
        get name() {
          draws++

          return 'Alpha'
        },
      },
      { value: 'openai/beta', name: 'Beta' },
      { value: 'openai/gamma', name: 'Gamma' },
    ],
  }
  const fact = { provider: 'openai', isNew: false, retired: false, successors: [] }
  const direct = { input: 1, output: 2, tiered: true as const }

  queryClient.setQueryData(
    queryKeys.modelCatalog('team-1'),
    indexCatalog([
      { ...fact, id: 'openai/alpha', name: 'Alpha', prices: { direct } },
      { ...fact, id: 'openai/beta', name: 'Beta' },
    ]),
  )
  const view = await mount(openCode, offered)
  const key = (name: string) =>
    act(() =>
      view.body
        .querySelector('input[aria-label="Search models"]')
        ?.dispatchEvent(new dom.KeyboardEvent('keydown', { key: name, bubbles: true })),
    )

  return {
    ...view,
    key,
    draws: () => draws,
    card: () => view.body.querySelector('[role="dialog"]')?.textContent ?? '',
    besideSearch: () =>
      [...view.body.querySelectorAll('button[aria-label^="Model details for "]')]
        .filter((button) => !button.closest('[role="listbox"]'))
        .map((button) => button.getAttribute('aria-label')),
    end: async () => {
      await view.unmount()
      queryClient.removeQueries({ queryKey: queryKeys.modelCatalog('team-1') })
    },
  }
}

test('moving the highlight changes the details button without drawing the list again', async () => {
  const list = await detailsList()

  try {
    const drawn = list.draws()
    const before = list.besideSearch()

    await list.key('ArrowDown')
    await list.key('ArrowDown')
    assert.notDeepEqual(list.besideSearch(), before)
    assert.equal(list.draws(), drawn)
  } finally {
    await list.end()
  }
})

test('an open card keeps its model, and a click away only closes it', async () => {
  const list = await detailsList()

  try {
    await list.press('button', 'Model details for Alpha')
    assert.match(list.card(), /Alpha.*Input1.*Output2.*Long conversations cost more\./u)
    await list.key('ArrowDown')
    await list.key('ArrowDown')
    assert.match(list.card(), /^Alpha/u)
    const backdrop = list.body.querySelector<HTMLElement>('.fixed.inset-0')

    assert.ok(backdrop)
    await act(() => {
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup'])
        backdrop.dispatchEvent(new dom.MouseEvent(type, { bubbles: true }) as unknown as Event)
      backdrop.click()
    })
    assert.equal(list.card(), '')
    assert.deepEqual(list.steps, [])
    assert.equal(
      list.body
        .querySelector('[role="option"][aria-selected="true"]')
        ?.textContent?.includes('Alpha'),
      true,
    )
  } finally {
    await list.end()
  }
})

test('without a public catalog no model offers details', async () => {
  const view = await mount(openCode)

  try {
    assert.equal(view.body.querySelector('button[aria-label^="Model details for "]'), null)
  } finally {
    await view.unmount()
  }
})
