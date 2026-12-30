import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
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

const summary: boolean[] = []
let urgent = false
let rtl = false

const direction = await import('../shell/inline-direction')
const { fromInlineStart } = direction

mock.module('../shell/inline-direction', () => ({
  ...direction,
  fromInlineStart: (x: number) => fromInlineStart(x, rtl),
}))
const realSummary = await import('../../lib/chatSummaryPanel')

mock.module('../../lib/chatSummaryPanel', () => ({
  ...realSummary,
  setChatSummaryOpen: (_pane: string, open: boolean) => summary.push(open),
}))
const realQueries = await import('./queries')

mock.module('./queries', () => ({
  ...realQueries,
  useBergaAttention: () => ({ urgent, focus: false }),
}))
mock.module('./LazyTower', () => ({
  LazyTowerFeed: () => createElement('div', { 'data-tower-body': '' }, 'TOWER'),
}))

const { TowerSidePanel, TowerToggle } = await import('./TowerSide')
const { resetTowerPanelForTest, setTowerPanel, TOWER_PANEL_MAX, TOWER_PANEL_MIN } =
  await import('./tower-panel')
const { createRoot } = await import('react-dom/client')

const KEY = 'mexerica.berga.towerPanel'

beforeEach(() => {
  summary.length = 0
  urgent = false
  rtl = false
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  resetTowerPanelForTest()
})

async function render(summaryOpen = false) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const view = (open: boolean) =>
    createElement(
      'div',
      null,
      createElement(TowerToggle, { teamId: 'team', userId: 'u1' }),
      createElement(TowerSidePanel, {
        teamId: 'team',
        userId: 'u1',
        summaryOpen: open,
        onOpenConversation: () => {},
      }),
    )

  await act(() => root.render(view(summaryOpen)))

  return {
    toggle: () => dom.document.querySelector('[data-tower-toggle]') as unknown as HTMLButtonElement,
    panel: () => dom.document.querySelector('[data-tower-panel]'),
    handle: () => dom.document.querySelector('[data-tower-panel] [role="separator"]'),
    width: () => dom.document.querySelector<HTMLElement>('[data-tower-panel]')?.style.width,
    button: (name: string) =>
      dom.document.querySelector(`[data-tower-panel] button[aria-label="${name}"]`) as unknown as
        HTMLButtonElement | undefined,
    rerender: (open: boolean) => act(() => root.render(view(open))),
    unmount: () => act(() => root.unmount()),
  }
}

const stored = () => JSON.parse(dom.localStorage.getItem(KEY) ?? 'null')

const pointer = (type: string, clientX: number, pointerId = 1) =>
  new dom.PointerEvent(type, { clientX, pointerId, bubbles: true, cancelable: true })

test('the header button opens the tower beside the chat, in the summary’s place, and remembers it', async () => {
  const view = await render()

  assert.equal(view.panel(), null, 'closed at first')
  assert.equal(view.toggle().getAttribute('aria-pressed'), 'false')
  await act(async () => view.toggle().click())
  assert.equal(view.panel()?.getAttribute('data-tower-panel'), 'side')
  assert.ok(view.panel()?.querySelector('[data-tower-body]'))
  assert.equal(view.toggle().getAttribute('aria-pressed'), 'true')
  assert.deepEqual(summary, [false], 'the summary panel closes')
  assert.equal(stored().open, true)

  await act(async () => view.toggle().click())
  assert.equal(view.panel(), null)
  assert.equal(stored().open, false)
  await view.unmount()
})

test('it expands over the whole chat, restores, and closes', async () => {
  setTowerPanel({ open: true })
  const view = await render()

  await act(async () => view.button('Expand')?.click())
  assert.equal(view.panel()?.getAttribute('data-tower-panel'), 'expanded')
  assert.equal(stored().expanded, true)
  await act(async () => view.button('Restore')?.click())
  assert.equal(view.panel()?.getAttribute('data-tower-panel'), 'side')
  await act(async () => view.button('Expand')?.click())
  await act(async () => view.button('Close')?.click())
  assert.equal(view.panel(), null)
  assert.deepEqual(stored(), { open: false, expanded: false, width: 420 }, 'closing also restores')
  await view.unmount()
})

test('opening the summary panel closes the tower', async () => {
  setTowerPanel({ open: true })
  const view = await render(false)

  assert.ok(view.panel())
  await view.rerender(true)
  assert.equal(view.panel(), null)
  await view.unmount()
})

test('its width stays between the limits and is read back after a reload', async () => {
  setTowerPanel({ open: true, width: 5000 })
  assert.equal(stored().width, TOWER_PANEL_MAX)
  setTowerPanel({ width: 10 })
  assert.equal(stored().width, TOWER_PANEL_MIN)

  dom.localStorage.setItem(KEY, JSON.stringify({ open: true, width: 512 }))
  resetTowerPanelForTest()
  const view = await render()

  assert.equal((view.panel() as unknown as HTMLElement | null)?.style.width, '512px')
  await view.unmount()
})

for (const reversed of [false, true]) {
  test(`a deep ${reversed ? 'RTL' : 'LTR'} drag closes only on release and reopening restores the saved width`, async () => {
    rtl = reversed
    setTowerPanel({ open: true, width: 512 })
    const view = await render()
    const edge = reversed ? 244 : 756

    await act(() => void view.handle()?.dispatchEvent(pointer('pointerdown', 500)))
    await act(() => void dom.dispatchEvent(pointer('pointermove', edge)))
    assert.equal(view.width(), '320px')
    assert.deepEqual(stored(), { open: true, expanded: false, width: 512 })

    await act(() => void dom.dispatchEvent(pointer('pointerup', edge, 2)))
    assert.ok(view.panel(), 'a different pointer cannot end the drag')
    await act(() => void dom.dispatchEvent(pointer('pointerup', edge)))
    assert.equal(view.panel(), null)
    assert.deepEqual(stored(), { open: false, expanded: false, width: 512 })
    await act(() => view.toggle().click())
    assert.equal(view.width(), '512px')
    await view.unmount()
  })
}

test('moving back before release resizes without folding and arrows still stop at the minimum', async () => {
  setTowerPanel({ open: true, width: 512 })
  const view = await render()

  await act(() => void view.handle()?.dispatchEvent(pointer('pointerdown', 500)))
  await act(() => void dom.dispatchEvent(pointer('pointermove', 800)))
  await act(() => void dom.dispatchEvent(pointer('pointerup', 710)))
  assert.deepEqual(stored(), { open: true, expanded: false, width: TOWER_PANEL_MIN })

  const arrow = (key: string) =>
    act(
      () =>
        void view
          .handle()
          ?.dispatchEvent(
            new dom.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
          ),
    )

  await arrow('ArrowRight')
  assert.equal(view.width(), '320px')
  await arrow('ArrowLeft')
  assert.equal(view.width(), '336px')
  await view.unmount()
})

test('pointer cancellation and Escape restore the width without closing the tower', async () => {
  setTowerPanel({ open: true, width: 512 })
  const view = await render()

  for (const cancel of [
    () => dom.dispatchEvent(pointer('pointercancel', 800)),
    () =>
      view
        .handle()
        ?.dispatchEvent(
          new dom.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        ),
  ]) {
    await act(() => void view.handle()?.dispatchEvent(pointer('pointerdown', 500)))
    await act(() => void dom.dispatchEvent(pointer('pointermove', 800)))
    assert.equal(view.width(), '320px')
    await act(() => {
      const handle = dom.document.querySelector<HTMLElement>(
        '[data-tower-panel] [role="separator"]',
      )
      const key = new dom.KeyboardEvent('keydown', {
        key: 'ArrowLeft',
        bubbles: true,
        cancelable: true,
      })

      handle?.focus()
      handle?.dispatchEvent(key)
      assert.equal(key.defaultPrevented, true)
    })
    assert.equal(stored().width, 512, 'the arrow key cannot commit a pointer preview')
    await act(() => void cancel())
    assert.equal(view.width(), '512px')
    assert.deepEqual(stored(), { open: true, expanded: false, width: 512 })
    await act(() => void dom.dispatchEvent(pointer('pointerup', 800)))
    assert.equal(view.width(), '512px')
  }
  await view.unmount()
})

test('a broken saved value starts closed', async () => {
  dom.localStorage.setItem(KEY, '{not json')
  resetTowerPanelForTest()
  const view = await render()

  assert.equal(view.panel(), null)
  await view.unmount()
})

test('an urgent notice marks the header button', async () => {
  urgent = true
  const view = await render()

  assert.equal(view.toggle().getAttribute('aria-label'), 'Control tower: an urgent notice')
  await view.unmount()
})
