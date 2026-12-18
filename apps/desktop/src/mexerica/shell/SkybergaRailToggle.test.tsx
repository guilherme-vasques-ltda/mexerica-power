// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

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

const { SkybergaRailToggle } = await import('./SkybergaRailToggle')
const { createRoot } = await import('react-dom/client')
const { SCREEN_SEEN_KEY } = await import('../skyberga/rail-toggle.ts')

type Settings = { enabled: boolean }

function fakes(start: boolean, grants: { screen: boolean; accessibility: boolean } | null) {
  let settings: Settings = { enabled: start }
  const patches: unknown[] = []
  const asked: string[] = []
  const bridge = {
    load: async () => settings as never,
    update: async (patch: Partial<Settings>) => {
      patches.push(patch)
      settings = { ...settings, ...patch }

      return settings as never
    },
  }
  const access = {
    read: async () => grants,
    ask: async (permission: 'screen' | 'accessibility') => {
      asked.push(permission)
    },
  }

  return { bridge, access, patches, asked }
}

async function render(props: Parameters<typeof SkybergaRailToggle>[0]) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(SkybergaRailToggle, props)))
  await act(async () => {})

  return {
    container,
    button: () => container.querySelector('[data-skyberga-rail]') as HTMLButtonElement | null,
    unmount: () => act(() => root.unmount()),
  }
}

test('without the Skyberga bridge the rail shows nothing', async () => {
  const view = await render({ bridge: null })

  assert.equal(view.button(), null)
  await view.unmount()
})

test('the button shows the state and flips the same main switch as Settings', async () => {
  const f = fakes(false, { screen: true, accessibility: true })
  const view = await render({ bridge: f.bridge, grants: f.access })

  assert.equal(view.button()?.getAttribute('data-skyberga-rail'), 'off')
  assert.equal(view.button()?.getAttribute('aria-label'), 'Skyberga: off')
  await act(async () => view.button()?.click())
  assert.deepEqual(f.patches, [{ enabled: true }])
  assert.equal(view.button()?.getAttribute('data-skyberga-rail'), 'on')
  assert.equal(view.button()?.getAttribute('aria-label'), 'Skyberga: on')
  assert.equal(dom.document.querySelector('[role="alertdialog"]'), null)
  await act(async () => view.button()?.click())
  assert.deepEqual(f.patches, [{ enabled: true }, { enabled: false }])
  await view.unmount()
})

test('turning on without Accessibility says so and opens its settings', async () => {
  const f = fakes(false, { screen: true, accessibility: false })
  const view = await render({ bridge: f.bridge, grants: f.access })

  await act(async () => view.button()?.click())
  const dialog = dom.document.querySelector('[role="alertdialog"]')

  assert.ok(dialog?.textContent?.includes('Mexerica needs Accessibility'))
  const open = [...dom.document.querySelectorAll('button')].find(
    (button) => button.textContent === 'Open System Settings',
  )

  await act(async () => open?.click())
  assert.deepEqual(f.asked, ['accessibility'])
  await view.unmount()
})

test('a Screen Recording grant seen before and now off reads as the update case', async () => {
  localStorage.setItem(SCREEN_SEEN_KEY, '1')
  const f = fakes(false, { screen: false, accessibility: true })
  const view = await render({ bridge: f.bridge, grants: f.access })

  await act(async () => view.button()?.click())
  assert.ok(
    dom.document
      .querySelector('[role="alertdialog"]')
      ?.textContent?.includes('After the update, macOS needs you'),
  )
  localStorage.removeItem(SCREEN_SEEN_KEY)
  await view.unmount()
})
