// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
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

const { SkybergaSettings } = await import('./SkybergaSettings')
const { SkybergaHudView } = await import('./SkybergaHud')
const { skybergaFixtures } = await import('../../../../../packages/skyberga/src/fixtures.ts')
const { createMemorySettingsBridge } = await import('./memory-settings.ts')
const { DEFAULT_QUICK_SETTINGS } = await import('./quick-preferences.ts')
const { createRoot } = await import('react-dom/client')

type Initial = Parameters<typeof createMemorySettingsBridge>[0]

const mounted: { unmount: () => void }[] = []

afterEach(async () => {
  for (const root of mounted.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
})

const settle = async () => {
  for (let turn = 0; turn < 8; turn++) await Promise.resolve()
}

async function mount(initial: Initial = {}) {
  const bridge = createMemorySettingsBridge(initial)
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  mounted.push(root)
  await act(async () => {
    root.render(createElement(SkybergaSettings, { bridge }))
    await settle()
  })
  const toggle = (name: string) =>
    container.querySelector(`[role="switch"][aria-label="${name}"]`) as unknown as HTMLButtonElement
  const click = (element: HTMLElement | undefined) =>
    act(async () => {
      element?.click()
      await settle()
    })

  return { bridge, container, toggle, click }
}

test('Skyberga Quick preferences obey the Skyberga master switch', async () => {
  const { toggle } = await mount({ enabled: false })
  const quickMaster = toggle('Enable Skyberga Quick')
  const draw = toggle('Draw on screen')
  const instant = toggle('Instant commands')
  const localVoice = toggle('Block Live mode')

  assert.ok(quickMaster && draw && instant && localVoice)
  assert.equal(toggle('Navigation in Show me'), null)
  assert.equal(toggle('Verify results'), null)
  assert.equal(toggle('Retry once when unconfirmed'), null)
  for (const sw of [quickMaster, draw, instant, localVoice]) {
    assert.equal(sw.getAttribute('aria-checked'), 'false')
    assert.equal(sw.disabled, true)
  }
})

test('turning on Skyberga Quick unlocks child flags, and turning off the master switch disables all of them', async () => {
  const { bridge, toggle, click } = await mount({
    enabled: true,
    quick: { ...DEFAULT_QUICK_SETTINGS },
  })
  const quickMaster = toggle('Enable Skyberga Quick')

  assert.equal(quickMaster.disabled, false)
  assert.equal(quickMaster.getAttribute('aria-checked'), 'true')
  await click(quickMaster)
  assert.equal(bridge.current().quick?.enabled, false)
  assert.equal(toggle('Draw on screen').disabled, true)

  await click(quickMaster)
  assert.equal(bridge.current().quick?.enabled, true)
  assert.equal(toggle('Draw on screen').disabled, false)
  assert.equal(toggle('Instant commands').getAttribute('aria-checked'), 'true')
  await click(toggle('Instant commands'))
  assert.equal(bridge.current().quick?.instant, false)
  await click(toggle('Instant commands'))
  assert.equal(bridge.current().quick?.instant, true)
  assert.equal(toggle('Navigation in Show me'), null)
  assert.equal(bridge.current().quick?.instantInShow, false)

  assert.equal(toggle('Draw on screen').getAttribute('aria-checked'), 'true')
  await click(toggle('Draw on screen'))
  assert.equal(bridge.current().quick?.ink, false)
  await click(toggle('Draw on screen'))
  assert.equal(bridge.current().quick?.ink, true)
  assert.equal(bridge.current().quick?.verify, false)

  // Turning off the master Skyberga switch immediately shows every Quick toggle off and disabled.
  await click(toggle('Use Skyberga on this Mac'))
  assert.equal(bridge.current().enabled, false)
  for (const label of [
    'Enable Skyberga Quick',
    'Draw on screen',
    'Instant commands',
    'Block Live mode',
  ]) {
    const sw = toggle(label)

    assert.equal(sw.getAttribute('aria-checked'), 'false', label)
    assert.equal(sw.disabled, true, label)
  }
})

test('SkybergaHudView shows Clear drawings only when annotations exist on an active session', async () => {
  let cleared = 0
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  mounted.push(root)
  const noop = () => {
    /* intentionally empty */
  }
  const renderHud = async (inkCount: number, snapshot = skybergaFixtures.idle) => {
    await act(async () => {
      root.render(
        createElement(SkybergaHudView, {
          snapshot,
          inkCount,
          onClearInk: () => {
            cleared += 1
          },
          onStop: noop,
          onClose: noop,
          onResume: noop,
          onModeChange: noop,
          onApproval: noop,
          onSend: noop,
        }),
      )
      await settle()
    })
  }
  const findClear = () =>
    [...container.querySelectorAll('button')].find(
      (btn) => btn.textContent.trim() === 'Clear drawings',
    ) as unknown as HTMLButtonElement | undefined

  await renderHud(0)
  assert.equal(findClear(), undefined)

  await renderHud(2)
  const btn = findClear()

  assert.ok(btn)
  await act(async () => {
    btn.click()
    await settle()
  })
  assert.equal(cleared, 1)

  // Stopped session hides Clear drawings.
  await renderHud(2, skybergaFixtures.stopped)
  assert.equal(findClear(), undefined)
})

test('SkybergaHudView renders Done only with confirmed evidence and unconfirmed notice otherwise', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  mounted.push(root)
  const noop = () => {
    /* intentionally empty */
  }
  const renderWithVerification = async (
    verification: { confirmed: boolean; code?: 'verify_unconfirmed' | 'plan_aborted' } | null,
  ) => {
    await act(async () => {
      root.render(
        createElement(SkybergaHudView, {
          snapshot: skybergaFixtures.idle,
          verification,
          onStop: noop,
          onClose: noop,
          onResume: noop,
          onModeChange: noop,
          onApproval: noop,
          onSend: noop,
        }),
      )
      await settle()
    })
  }

  await renderWithVerification({ confirmed: true })
  const confirmed = container.querySelector('[role="status"][data-verify-confirmed="true"]')

  assert.ok(confirmed)
  assert.match(confirmed.textContent, /Done/)

  await renderWithVerification({ confirmed: false, code: 'plan_aborted' })
  const unconfirmed = container.querySelector('[role="status"][data-verify-confirmed="false"]')

  assert.ok(unconfirmed)
  assert.match(unconfirmed.textContent, /Could not confirm it finished/)
  assert.match(unconfirmed.textContent, /unexpected dialog or window change/)
})
