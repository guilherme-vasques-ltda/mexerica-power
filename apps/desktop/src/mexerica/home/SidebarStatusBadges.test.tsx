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

const mount = async (counts: Counts) => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const draw = async (next: Counts) => {
    await act(() => root.render(createElement(SidebarStatusBadges, { counts: next })))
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
const visibleNumber = (el: HTMLElement) =>
  el.querySelector('[aria-hidden="true"]')?.textContent ?? ''
const srLabel = (el: HTMLElement) => el.querySelector('.sr-only')?.textContent ?? ''

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  setSidebarStatusCounters(true)
})

test('nothing is drawn when no conversation is waiting or failed', async () => {
  const view = await mount({ waiting: 0, failed: 0 })

  assert.equal(pills(view.container).length, 0)
  assert.equal(view.container.textContent, '')
  view.unmount()
})

test('the waiting pill shows 1 to 9 as is and 9+ from 10, with the real count for readers', async () => {
  const view = await mount({ waiting: 1, failed: 0 })
  const waiting = () => pill(view.container, 'waiting') as HTMLElement

  assert.equal(visibleNumber(waiting()), '1')
  assert.equal(srLabel(waiting()), '1 waiting for you')
  assert.equal(pills(view.container).length, 1)

  await view.draw({ waiting: 9, failed: 0 })
  assert.equal(visibleNumber(waiting()), '9')
  assert.equal(srLabel(waiting()), '9 waiting for you')

  await view.draw({ waiting: 10, failed: 0 })
  assert.equal(visibleNumber(waiting()), '9+')
  assert.equal(srLabel(waiting()), '10 waiting for you')
  view.unmount()
})

test('the failed pill is red, shows 9+ from 10 and names its count', async () => {
  const view = await mount({ waiting: 0, failed: 1 })
  const failed = () => pill(view.container, 'failed') as HTMLElement

  assert.equal(visibleNumber(failed()), '1')
  assert.equal(srLabel(failed()), '1 failed')
  assert.match(failed().className, /bg-status-danger/)
  assert.match(failed().className, /text-inverse/)

  await view.draw({ waiting: 0, failed: 12 })
  assert.equal(visibleNumber(failed()), '9+')
  assert.equal(srLabel(failed()), '12 failed')
  view.unmount()
})

test('waiting and failed appear side by side, each with its own token colour', async () => {
  const view = await mount({ waiting: 2, failed: 3 })
  const shown = pills(view.container)

  assert.deepEqual(
    shown.map((node) => node.getAttribute('data-sidebar-status')),
    ['waiting', 'failed'],
  )
  const waiting = pill(view.container, 'waiting') as HTMLElement
  const failed = pill(view.container, 'failed') as HTMLElement

  assert.match(waiting.className, /bg-status-attention/)
  assert.match(waiting.className, /text-inverse/)
  assert.equal(visibleNumber(waiting), '2')
  assert.equal(srLabel(waiting), '2 waiting for you')
  assert.equal(visibleNumber(failed), '3')
  assert.equal(srLabel(failed), '3 failed')
  view.unmount()
})

test('turning the preference off hides every counter and turning it on brings them back', async () => {
  const view = await mount({ waiting: 2, failed: 1 })

  await act(() => setSidebarStatusCounters(false))
  assert.equal(dom.localStorage.getItem(SIDEBAR_STATUS_COUNTERS_KEY), 'off')
  await view.draw({ waiting: 2, failed: 1 })
  assert.equal(pills(view.container).length, 0)

  await act(() => setSidebarStatusCounters(true))
  await view.draw({ waiting: 2, failed: 1 })
  assert.equal(pills(view.container).length, 2)
  view.unmount()
})

test('hovering a pill shows its tooltip in words', async () => {
  const view = await mount({ waiting: 2, failed: 0 })
  const waiting = pill(view.container, 'waiting') as HTMLElement
  const trigger = waiting.closest('[data-base-ui-tooltip-trigger]') ?? waiting

  await act(() => {
    trigger.dispatchEvent(
      new dom.PointerEvent('pointerenter', {
        bubbles: true,
        pointerType: 'mouse',
      }) as unknown as Event,
    )
    trigger.dispatchEvent(new dom.MouseEvent('mouseenter', { bubbles: true }) as unknown as Event)
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 350))
  })
  assert.ok(
    dom.document.body.textContent?.includes('2 waiting for you'),
    'the tooltip names the count in words',
  )
  view.unmount()
})
