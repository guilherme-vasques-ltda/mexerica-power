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
  const draw = toggle('Draw on screen')
  const instant = toggle('Instant commands')
  const localVoice = toggle('Block Live mode')

  assert.ok(draw && instant && localVoice)
  assert.equal(toggle('Navigation in Show me'), null)
  assert.equal(toggle('Verify results'), null)
  assert.equal(toggle('Retry once when unconfirmed'), null)
  for (const sw of [draw, instant, localVoice]) {
    assert.equal(sw.getAttribute('aria-checked'), 'false')
    assert.equal(sw.disabled, true)
  }
})

test('each one has a switch of its own, and turning off the master switch disables all of them', async () => {
  const { bridge, toggle, click } = await mount({
    enabled: true,
    quick: { ...DEFAULT_QUICK_SETTINGS },
  })

  assert.equal(toggle('Enable Skyberga Quick'), null, 'no switch above them')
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
  for (const label of ['Draw on screen', 'Instant commands', 'Block Live mode']) {
    const sw = toggle(label)

    assert.equal(sw.getAttribute('aria-checked'), 'false', label)
    assert.equal(sw.disabled, true, label)
  }
})

test('who had turned all of them off keeps them off, and turns on only what they choose', async () => {
  const quick = { ...DEFAULT_QUICK_SETTINGS, enabled: false }
  const { bridge, toggle, click } = await mount({ enabled: true, quick })

  for (const label of ['Draw on screen', 'Instant commands', 'Saved requests'])
    assert.equal(toggle(label).getAttribute('aria-checked'), 'false', label)
  assert.equal(toggle('Numbers to choose by').disabled, true, 'it needs the instant commands')
  assert.deepEqual(bridge.current().quick, quick, 'opening the page changes nothing')

  await click(toggle('Draw on screen'))
  assert.equal(toggle('Draw on screen').getAttribute('aria-checked'), 'true')
  for (const label of ['Instant commands', 'Saved requests', 'Voice on this Mac'])
    assert.equal(toggle(label).getAttribute('aria-checked'), 'false', label)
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

test('the words the person types are saved when they leave the field', async () => {
  const { bridge, container, click } = await mount({
    enabled: true,
    quick: { ...DEFAULT_QUICK_SETTINGS },
  })
  const change = container.querySelector('button[aria-label="Change: Words you say often"]')

  await click(change as unknown as HTMLButtonElement)
  const field = container.querySelector(
    'input[aria-label="Words you say often"]',
  ) as unknown as HTMLInputElement

  assert.ok(field)
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
      field,
      'Mexerica,  Zé do Pão, <b>',
    )
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    await settle()
  })
  assert.deepEqual(bridge.current().quick?.words, [])
  await act(async () => {
    field.dispatchEvent(new dom.Event('focusout', { bubbles: true }) as unknown as Event)
    await settle()
  })
  assert.deepEqual(bridge.current().quick?.words, ['Mexerica', 'Zé do Pão'])
  assert.ok(container.textContent.includes('Mexerica, Zé do Pão'))
})
