// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window({
  settings: { navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } },
})
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { DesktopSettings } = await import('./DesktopSettings')
const { SKYBERGA_SECTION } = await import('./desktop-bridge.ts')
const { unifiedSettingsGroups } = await import('../settings/catalog.ts')

test('off the Mac, Settings lists Skyberga and says in one sentence where it runs', async () => {
  const listed = unifiedSettingsGroups([], { berga: false, files: false }).some((group) =>
    group.items.some(({ key }) => key === SKYBERGA_SECTION),
  )

  assert.equal(listed, true)
  const el = dom.document.createElement('div')
  const root = createRoot(el as unknown as HTMLElement)

  await act(async () => root.render(createElement(DesktopSettings)))
  assert.match(el.textContent ?? '', /runs only on the Mac for now/)
  assert.equal(el.querySelector('button'), null)
  await act(() => root.unmount())
})
