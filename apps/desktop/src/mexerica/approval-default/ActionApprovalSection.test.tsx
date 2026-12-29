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

const { ActionApprovalSection } = await import('./ActionApprovalSection')
const { catastropheGuardQuery } = await import('./useApprovalDefault')
const { APPROVAL_NOTICE_KEY } = await import('./mode')
const { PERMISSION_MODE_KEY } = await import('../../lib/permissionMode')
const { queryClient } = await import('../../lib/query/client')
const { createRoot } = await import('react-dom/client')

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  queryClient.clear()
})

async function render(guarded: boolean) {
  queryClient.setQueryData(catastropheGuardQuery(undefined).queryKey, guarded)
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(ActionApprovalSection)))

  return { container, root }
}

async function pick(label: string) {
  const option = [...dom.document.querySelectorAll('[role="option"]')].find((item) =>
    item.textContent?.includes(label),
  ) as HTMLElement

  await act(() => option.click())
}

test('with the check and no pick, it shows Approve automatically and saves Ask first', async () => {
  dom.localStorage.setItem(APPROVAL_NOTICE_KEY, '1')
  const { container, root } = await render(true)
  const trigger = container.querySelector('[role="combobox"]') as HTMLElement

  assert.equal(trigger.getAttribute('aria-label'), 'Action approval')
  assert.ok(trigger.textContent?.includes('Approve automatically'))
  assert.ok(container.textContent?.includes('Dangerous commands still ask for confirmation.'))
  await act(() => trigger.click())
  await pick('Ask first')
  assert.equal(dom.localStorage.getItem(PERMISSION_MODE_KEY), 'auto')
  assert.ok(container.textContent?.includes('Agents ask before actions that change something.'))
  await act(() => root.unmount())
})

test('on an older server, nothing saved stays on Ask first, and a pick is kept', async () => {
  const { container, root } = await render(false)
  const trigger = container.querySelector('[role="combobox"]') as HTMLElement

  assert.ok(trigger.textContent?.includes('Ask first'))
  await act(() => trigger.click())
  await pick('Approve automatically')
  assert.equal(dom.localStorage.getItem(PERMISSION_MODE_KEY), 'bypass')
  assert.ok(container.textContent?.includes('Agents act without asking.'))
  assert.ok(!container.textContent?.includes('Dangerous commands'))
  await act(() => root.unmount())
})

test('opening Action approval does not save a mode or consume the notice', async () => {
  const { container, root } = await render(true)

  assert.match(container.textContent ?? '', /Ask first/)
  assert.equal(dom.localStorage.getItem(PERMISSION_MODE_KEY), null)
  assert.equal(dom.localStorage.getItem(APPROVAL_NOTICE_KEY), null)
  await act(() => root.unmount())
})
