import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createRef } from 'react'

import type { SessionConfigOption } from '../../api/session-config-types'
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

Object.assign(dom, {
  api: {
    onAppShortcut: (listener: (action: string) => void) => {
      shellListeners.add(listener)

      return () => shellListeners.delete(listener)
    },
  },
})

mock.module('../../hooks/useLocalRuntimeState', () => ({ useLocalRuntimeState: () => null }))
mock.module('../connect-ai/state', () => ({
  useConnectAiLinks: () => [],
  useConnectAiCard: () => undefined,
}))

const { createRoot } = await import('react-dom/client')
const { ChatPickerColumns } = await import('./ChatPickerColumns')
const { resetFavoritesForTest } = await import('./modelFavorites')
const { numberShortcutsClaimed } = await import('./modelNumberShortcut')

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

async function mount(overrides: Partial<RuntimeControl> = {}) {
  localStorage.clear()
  resetFavoritesForTest()
  const steps: string[] = []
  const control: RuntimeControl = {
    value: { id: 'codex-laptop', provider: 'codex', label: 'Codex' },
    options: [
      agent('codex-laptop', 'codex', 'laptop', 'Work laptop'),
      agent('claude-laptop', 'claude-code', 'laptop', 'Work laptop'),
      agent('claude-desktop', 'claude-code', 'desktop', 'Home desktop'),
    ],
    onSelect: (id) => steps.push(`move:${id}`),
    onAddAgent: () => steps.push('connect'),
    ...overrides,
  }
  const container = dom.document.createElement('div')

  dom.document.body.replaceChildren(container as never)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      <ChatPickerColumns
        engine={{ control, onOpen: () => steps.push('runtimes') }}
        model={model}
        effort={effort}
        blocked={false}
        onSelect={(value) => steps.push(`model:${value}`)}
        onSelectEffort={(id, value) => steps.push(`${id}:${value}`)}
        searchRef={createRef()}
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

  return { steps, body, rail, press, unmount: () => act(() => root.unmount()) }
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
  assert.deepEqual(view.steps, ['close', 'connect'])
  await view.unmount()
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
  assert.deepEqual(view.steps, ['effort:low'])
  await view.unmount()
})

test('the open list claims ⌘1…⌘9 from the app and picks by position', async () => {
  const view = await mount()

  assert.equal(numberShortcutsClaimed(), true)
  await act(() => {
    for (const listener of shellListeners) listener('select-tab-3')
  })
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

test('another engine lists where it runs, warns, and moving goes through the chat own move', async () => {
  const view = await mount()

  await view.press('[role="toolbar"] button', 'Claude Code')
  assert.match(view.body.textContent ?? '', /Switching the engine moves this chat to it/u)
  assert.equal(
    view.body.querySelector('[role="radiogroup"]'),
    null,
    'no effort for an engine not in use',
  )
  const places = [...view.body.querySelectorAll('ul button')].map((button) => button.textContent)

  assert.deepEqual(places, ['Work laptop', 'Home desktopAnother computer'])
  await view.press('ul button', 'Home desktop')
  assert.deepEqual(view.steps, ['close', 'move:claude-desktop'])
  await view.unmount()
})

test('while a move is in flight no place can be picked', async () => {
  const view = await mount({ selectDisabled: true })

  await view.press('[role="toolbar"] button', 'Claude Code')
  assert.ok(
    [...view.body.querySelectorAll<HTMLButtonElement>('ul button')].every(
      (button) => button.disabled,
    ),
  )
  await view.unmount()
})
