import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { SidebarStatusBadges } = await import('./SidebarStatusBadges')
const { SIDEBAR_STATUS_COUNTERS_KEY, setSidebarStatusCounters } =
  await import('./sidebarStatusPreference')
const { createRoot } = await import('react-dom/client')

type Counts = { waiting: number; failed: number }
type Variant = 'summary' | 'row'

const mount = async (counts: Counts, variant: Variant = 'summary') => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const draw = async (next: Counts, nextVariant: Variant = variant) => {
    await act(() =>
      root.render(createElement(SidebarStatusBadges, { counts: next, variant: nextVariant })),
    )
  }

  await draw(counts)

  return {
    container,
    draw,
    unmount: () => {
      act(() => root.unmount())
      container.remove()
    },
  }
}

const pills = (scope: Element) => [...scope.querySelectorAll('[data-sidebar-status]')]
const pill = (scope: Element, kind: 'waiting' | 'failed') =>
  scope.querySelector(`[data-sidebar-status="${kind}"]`) as HTMLElement | null
const visibleNumber = (el: HTMLElement) => {
  const copy = el.cloneNode(true) as HTMLElement

  for (const hidden of copy.querySelectorAll('.sr-only')) hidden.remove()

  return copy.textContent?.trim() ?? ''
}
const srLabel = (el: HTMLElement) => el.querySelector('.sr-only')?.textContent ?? ''
const accessibleLabel = (el: HTMLElement) =>
  srLabel(el) || el.querySelector('[aria-label]')?.getAttribute('aria-label') || ''

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  setSidebarStatusCounters(true)
})

test('nothing is drawn when no conversation is waiting or failed', async () => {
  for (const variant of ['summary', 'row'] as const) {
    const view = await mount({ waiting: 0, failed: 0 }, variant)

    assert.equal(pills(view.container).length, 0)
    assert.equal(view.container.textContent, '')
    view.unmount()
  }
})

test('the summary waiting badge uses the md count badge, 9+ above 9 and names the real count', async () => {
  const view = await mount({ waiting: 1, failed: 0 })
  const waiting = () => pill(view.container, 'waiting') as HTMLElement

  assert.equal(visibleNumber(waiting()), '1')
  assert.equal(accessibleLabel(waiting()), '1 waiting for you')
  assert.match(waiting().innerHTML, /\bh-5\b/)
  assert.match(waiting().innerHTML, /\bmin-w-5\b/)
  assert.match(waiting().innerHTML, /text-\[11px\]/)
  assert.match(waiting().innerHTML, /\bbg-action-primary\b/)
  assert.doesNotMatch(waiting().innerHTML, /bg-status-attention/)
  assert.equal(pills(view.container).length, 1)

  await view.draw({ waiting: 9, failed: 0 })
  assert.equal(visibleNumber(waiting()), '9')
  assert.equal(accessibleLabel(waiting()), '9 waiting for you')

  await view.draw({ waiting: 10, failed: 0 })
  assert.equal(visibleNumber(waiting()), '9+')
  assert.equal(accessibleLabel(waiting()), '10 waiting for you')
  view.unmount()
})

test('the summary failed counter is a danger alert icon with its count and no red pill', async () => {
  const view = await mount({ waiting: 0, failed: 1 })
  const failed = () => pill(view.container, 'failed') as HTMLElement

  assert.equal(visibleNumber(failed()), '1')
  assert.equal(srLabel(failed()), '1 failed')
  assert.ok(failed().querySelector('svg'))
  assert.match(failed().className, /text-status-danger/)
  assert.doesNotMatch(failed().className, /bg-status-danger/)
  assert.doesNotMatch(failed().innerHTML, /\bbg-status-danger\b/)

  await view.draw({ waiting: 0, failed: 12 })
  assert.equal(visibleNumber(failed()), '9+')
  assert.equal(srLabel(failed()), '12 failed')
  view.unmount()
})

test('summary waiting and failed appear side by side, each with its own token colour', async () => {
  const view = await mount({ waiting: 2, failed: 3 })
  const shown = pills(view.container)

  assert.deepEqual(
    shown.map((node) => node.getAttribute('data-sidebar-status')),
    ['waiting', 'failed'],
  )
  const waiting = pill(view.container, 'waiting') as HTMLElement
  const failed = pill(view.container, 'failed') as HTMLElement

  assert.match(waiting.innerHTML, /\bbg-action-primary\b/)
  assert.equal(visibleNumber(waiting), '2')
  assert.equal(accessibleLabel(waiting), '2 waiting for you')
  assert.match(failed.className, /text-status-danger/)
  assert.equal(visibleNumber(failed), '3')
  assert.equal(srLabel(failed), '3 failed')
  view.unmount()
})

test('an open row waiting on 1 shows nothing, and the md pill appears from 2 up', async () => {
  const view = await mount({ waiting: 1, failed: 0 }, 'row')

  assert.equal(pills(view.container).length, 0)

  await view.draw({ waiting: 2, failed: 0 })
  const waiting = () => pill(view.container, 'waiting') as HTMLElement

  assert.equal(pills(view.container).length, 1)
  assert.equal(visibleNumber(waiting()), '2')
  assert.equal(accessibleLabel(waiting()), '2 waiting for you')
  assert.match(waiting().innerHTML, /\bh-5\b/)
  assert.match(waiting().innerHTML, /\bbg-action-primary\b/)

  await view.draw({ waiting: 12, failed: 0 })
  assert.equal(visibleNumber(waiting()), '9+')
  assert.equal(accessibleLabel(waiting()), '12 waiting for you')
  view.unmount()
})

test('an open failed row shows only one danger alert with the Failed label and no number', async () => {
  const view = await mount({ waiting: 0, failed: 1 }, 'row')
  const failed = () => pill(view.container, 'failed') as HTMLElement

  assert.equal(pills(view.container).length, 1)
  assert.equal(visibleNumber(failed()), '')
  assert.equal(srLabel(failed()), 'Failed')
  assert.ok(failed().querySelector('svg'))
  assert.match(failed().className, /text-status-danger/)
  assert.doesNotMatch(failed().className, /bg-status-danger/)

  await view.draw({ waiting: 0, failed: 3 })
  assert.equal(visibleNumber(failed()), '')
  assert.equal(srLabel(failed()), 'Failed')
  assert.equal(pills(view.container).length, 1)
  view.unmount()
})

test('turning the preference off hides every counter and turning it on brings them back', async () => {
  for (const variant of ['summary', 'row'] as const) {
    const view = await mount({ waiting: 2, failed: 1 }, variant)

    await act(() => setSidebarStatusCounters(false))
    assert.equal(dom.localStorage.getItem(SIDEBAR_STATUS_COUNTERS_KEY), 'off')
    await view.draw({ waiting: 2, failed: 1 })
    assert.equal(pills(view.container).length, 0)

    await act(() => setSidebarStatusCounters(true))
    await view.draw({ waiting: 2, failed: 1 })
    assert.equal(pills(view.container).length, 2)
    view.unmount()
  }
})

test('every counter is wrapped in a tooltip trigger that carries its accessible label', async () => {
  const view = await mount({ waiting: 2, failed: 1 })
  const waiting = pill(view.container, 'waiting') as HTMLElement
  const failed = pill(view.container, 'failed') as HTMLElement

  assert.ok(waiting.closest('[data-base-ui-tooltip-trigger]'))
  assert.ok(failed.closest('[data-base-ui-tooltip-trigger]'))
  assert.equal(accessibleLabel(waiting), '2 waiting for you')
  assert.equal(accessibleLabel(failed), '1 failed')
  view.unmount()

  dom.document.body.innerHTML = ''
  const row = await mount({ waiting: 0, failed: 1 }, 'row')
  const failedRow = pill(row.container, 'failed') as HTMLElement

  assert.ok(failedRow.closest('[data-base-ui-tooltip-trigger]'))
  assert.equal(accessibleLabel(failedRow), 'Failed')
  row.unmount()
})
