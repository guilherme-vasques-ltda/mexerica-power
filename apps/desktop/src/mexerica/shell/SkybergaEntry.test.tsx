// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { SessionSnapshot } from '../skyberga/bridge.ts'
import type { EntryBridge } from './SkybergaEntry'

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

const told: unknown[] = []

mock.module('../../components/ui/toast', () => ({
  toast: {
    info: (title: unknown) => told.push(title),
    error: (title: unknown) => told.push(title),
  },
}))
const { SkybergaEntry } = await import('./SkybergaEntry')
const { NO_ACTIVITY } = await import('../skyberga/bar-view.ts')
const { guardSettings } = await import('../skyberga/settings-guard.ts')
const { DEFAULT_SETTINGS } = await import('../skyberga/memory-settings.ts')
const { offerOpen } = await import('../skyberga/opener.ts')
const { skybergaFixtures } = await import('../../../../../packages/skyberga/src/fixtures.ts')
const { createRoot } = await import('react-dom/client')
const { SCREEN_SEEN_KEY } = await import('../skyberga/rail-toggle.ts')

type Update = typeof NO_ACTIVITY

function fakes(start: boolean, grants: { screen: boolean; accessibility: boolean } | null) {
  let settings = { enabled: start }
  let up: SessionSnapshot | null = null
  let tell!: (snapshot: SessionSnapshot) => void
  let say!: (update: Update) => void
  const patches: unknown[] = []
  const asked: string[] = []
  const requests: unknown[] = []
  const bridge: EntryBridge = {
    settings: {
      load: async () => settings as never,
      update: async (patch) => {
        patches.push(patch)
        settings = { ...settings, ...(patch as { enabled: boolean }) }

        return settings as never
      },
    },
    session: {
      getSnapshot: async () => up,
      onSnapshot: (listener) => {
        tell = listener

        return () => undefined
      },
    },
    host: {
      bar: async () => null,
      onBar: (listener) => {
        say = listener

        return () => undefined
      },
      request: (value) => requests.push(value),
      opening: () => void requests.push('opening'),
    },
  }
  const access = {
    read: async () => grants,
    ask: async (permission: 'screen' | 'accessibility') => {
      asked.push(permission)
    },
  }

  return {
    bridge,
    access,
    patches,
    asked,
    requests,
    turnOff: () => {
      settings = { enabled: false }
    },
    tell(snapshot: SessionSnapshot) {
      up = snapshot

      return act(async () => tell(snapshot))
    },
    say: (update: Partial<Update>) => act(async () => say({ ...NO_ACTIVITY, ...update })),
  }
}

async function render(props: Parameters<typeof SkybergaEntry>[0]) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(SkybergaEntry, props)))
  await act(async () => {})
  const button = () =>
    container.querySelector('[data-skyberga-entry]') as unknown as HTMLButtonElement | null

  return {
    button,
    status: () => button()?.getAttribute('data-skyberga-entry'),
    label: () => button()?.getAttribute('aria-label'),
    click: () => act(async () => button()?.click()),
    unmount: () => act(() => root.unmount()),
  }
}

test('without the Skyberga bridge the rail shows nothing', async () => {
  const view = await render({ bridge: null })

  assert.equal(view.button(), null)
  await view.unmount()
})

test('a click turns it on and opens the conversation on the screen; no click turns it off', async () => {
  const f = fakes(false, { screen: true, accessibility: true })
  const view = await render({ bridge: f.bridge, grants: f.access })
  const opened: boolean[] = []
  const withdraw = offerOpen(async () => {
    opened.push((await f.bridge.settings.load()).enabled)
  })

  assert.equal(view.status(), 'off')
  assert.equal(view.label(), 'Skyberga: off')
  assert.equal(view.button()?.hasAttribute('aria-pressed'), false, 'it opens, it does not toggle')
  await view.click()
  assert.deepEqual(f.patches, [{ enabled: true }])
  assert.deepEqual(opened, [true], 'on before it opens')
  assert.equal(view.status(), 'ready')
  assert.equal(view.label(), 'Skyberga: on')
  await view.click()
  assert.deepEqual(opened, [true, true])
  f.turnOff()
  await view.click()
  assert.deepEqual(f.patches, [{ enabled: true }, { enabled: true }], 'off in Settings meanwhile')
  withdraw()
  await view.unmount()
})

test('the pill is asked for at the click, before the settings and the conversation', async () => {
  const f = fakes(true, null)
  const order: string[] = []
  const load = f.bridge.settings.load

  f.bridge.settings.load = () => {
    order.push('settings')

    return load()
  }
  f.bridge.host!.opening = () => void order.push('pill')
  const view = await render({ bridge: f.bridge, grants: f.access })

  order.length = 0
  await view.click()
  assert.deepEqual(order, ['settings'], 'no pill with nothing to open')
  const withdraw = offerOpen(async () => void order.push('conversation'))

  order.length = 0
  await view.click()
  assert.deepEqual(order, ['pill', 'settings', 'conversation'])
  withdraw()
  told.length = 0
  await view.unmount()
})

test('the icon says ready, working and needs you, and a click shows the bar that is up', async () => {
  const f = fakes(true, null)
  const view = await render({ bridge: f.bridge, grants: f.access })
  let opened = 0
  const withdraw = offerOpen(async () => {
    opened++
  })

  await f.tell(skybergaFixtures.idle)
  assert.equal(view.status(), 'ready')
  await f.say({ step: 'Clicking Send' })
  assert.equal(view.status(), 'working')
  await f.say({ needs: 'Type your password' })
  assert.equal(view.status(), 'needed')
  assert.equal(view.label(), 'Skyberga: I need you')
  await view.click()
  assert.deepEqual(f.requests, [{ type: 'show' }])
  assert.equal(opened, 0, 'the session that is up is not started again')
  assert.deepEqual(f.patches, [])
  await f.tell({ ...skybergaFixtures.stopped, revision: skybergaFixtures.idle.revision + 1 })
  assert.equal(view.status(), 'ready')
  withdraw()
  await view.unmount()
})

test('with no conversation on the screen it turns on and says what to do', async () => {
  const f = fakes(false, { screen: true, accessibility: true })
  const view = await render({ bridge: f.bridge, grants: f.access })

  await view.click()
  assert.equal(view.status(), 'ready')
  assert.deepEqual(told, ['Open one of your conversations, then click Skyberga again.'])
  assert.deepEqual(f.requests, [])
  await view.unmount()
})

test('a switch that fails says so and stays off', async () => {
  const f = fakes(false, null)

  f.bridge.settings.update = async () => {
    throw new Error('no answer')
  }
  const view = await render({ bridge: f.bridge, grants: f.access })

  await view.click()
  assert.equal(view.status(), 'off')
  assert.equal(view.label(), 'Skyberga could not be switched. Try again.')
  assert.equal(told.at(-1), 'Skyberga could not be switched. Try again.')
  await view.unmount()
})

test('turned off in Settings, in this same window, it says so at once', async () => {
  const f = fakes(true, null)
  const view = await render({ bridge: f.bridge, grants: f.access })
  const state = { ...DEFAULT_SETTINGS, enabled: false }
  const page = guardSettings({ load: async () => state, update: async () => state } as never)

  assert.equal(view.status(), 'ready')
  await act(async () => {
    await page.update({ enabled: false })
  })
  assert.equal(view.status(), 'off')
  await view.unmount()
})

test('when it cannot be checked it stays in view, and a click tries again', async () => {
  const f = fakes(true, null)
  const { load } = f.bridge.settings

  f.bridge.settings.load = async () => {
    throw new Error('no answer')
  }
  const view = await render({ bridge: f.bridge, grants: f.access })

  assert.equal(view.status(), 'unknown')
  assert.equal(view.label(), 'Skyberga: could not check. Click to try again.')
  f.bridge.settings.load = load
  await view.click()
  assert.equal(view.status(), 'ready')
  await view.unmount()
})

test('Live shows on the icon while it listens, speaks or waits for the person', async () => {
  const f = fakes(true, null)
  const view = await render({ bridge: f.bridge, grants: f.access })

  await f.tell(skybergaFixtures.idle)
  await f.say({ live: 'listening' })
  assert.deepEqual([view.status(), view.label()], ['working', 'Skyberga: Listening'])
  await f.say({ live: 'speaking' })
  assert.deepEqual([view.status(), view.label()], ['working', 'Skyberga: Speaking'])
  await f.say({ live: 'needs' })
  assert.deepEqual([view.status(), view.label()], ['needed', 'Skyberga: I need you'])
  await f.say({ live: null })
  assert.deepEqual([view.status(), view.label()], ['ready', 'Skyberga: Ready'])
  await view.unmount()
})

test('turning on without Accessibility says so and opens its settings', async () => {
  const f = fakes(false, { screen: true, accessibility: false })
  const view = await render({ bridge: f.bridge, grants: f.access })
  const before = told.length

  await act(async () => view.button()?.click())
  assert.equal(told.length, before, 'one notice at a time')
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
