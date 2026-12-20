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

const { ActivityDetailPreference } = await import('./ActivityDetailPreference')
const { setActivityDetailLevel, ACTIVITY_DETAIL_KEY, DEFAULT_ACTIVITY_DETAIL_LEVEL } =
  await import('../activity-detail/preference')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  setActivityDetailLevel(DEFAULT_ACTIVITY_DETAIL_LEVEL)
})

test('the Appearance selector lists the four levels and saves the choice', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(ActivityDetailPreference)))
  const trigger = container.querySelector('[role="combobox"]') as HTMLElement

  assert.equal(container.querySelector('legend')?.textContent, 'Technical activity')
  assert.equal(trigger.getAttribute('aria-label'), 'Technical activity')
  assert.ok(container.textContent?.includes('Shows every step and message.'))
  await act(() => trigger.click())
  const items = [...dom.document.querySelectorAll('[role="option"]')].map(
    (item) => item.textContent,
  )

  assert.ok(items.some((item) => item?.includes('Show everything')))
  assert.ok(items.some((item) => item?.includes('Hide successful steps')))
  assert.ok(items.some((item) => item?.includes('Hide technical steps')))
  assert.ok(items.some((item) => item?.includes('Zen mode')))
  const zen = [...dom.document.querySelectorAll('[role="option"]')].find((item) =>
    item.textContent?.includes('Zen mode'),
  ) as HTMLElement

  await act(() => zen.click())
  assert.equal(dom.localStorage.getItem(ACTIVITY_DETAIL_KEY), 'zen')
  assert.ok(container.textContent?.includes('Shows only your requests'))
  await act(() => root.unmount())
})
