import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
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
// The window only dispatches its own events.
browser.Event = dom.Event
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
const calls: unknown[][] = []
const decision = { name: 'report', revision: 'abc' }

mock.module('../../components/ui/toast', () => ({ toast: { success: () => {} } }))
Object.assign(dom, {
  api: {
    mexericaSkillRestore: async (...args: unknown[]) => {
      calls.push(args)

      return decision
    },
  },
})
const { createRoot } = await import('react-dom/client')
const { RestoreInstructions } = await import('./RestoreInstructions')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { SKILL_APPROVAL_ASKED, askedSkillApproval } = await import('./asked')
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)))
const text = () => dom.document.body.textContent ?? ''
const button = (label: string) =>
  [...dom.document.querySelectorAll('button')].find((row) => row.textContent?.startsWith(label))
const click = async (label: string) => {
  const target = button(label)

  assert.ok(target, label)
  await act(async () => target.click())
  await settle()
}

test('compares old text and submits only compatible version numbers to review', async () => {
  const host = dom.document.createElement('div')

  dom.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  const client = new QueryClient()
  const opened: unknown[] = []

  dom.addEventListener(SKILL_APPROVAL_ASKED, () => opened.push(askedSkillApproval()))
  const preview = {
    base: 3,
    current: 'Now',
    pending: false,
    versions: [
      { revision: 2, text: 'Earlier', compatible: true },
      { revision: 1, text: 'Other', compatible: false },
    ],
  }

  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(RestoreInstructions, { teamId: 'team', name: 'report', preview }),
      ),
    ),
  )
  assert.doesNotMatch(text(), /Earlier/)
  await click('Version 1')
  assert.match(text(), /Other files have changed/)
  assert.equal(button('Suggest version'), undefined)
  await click('Version 2')
  assert.match(text(), /Now/)
  assert.match(text(), /Earlier/)
  await click('Suggest version 2')
  assert.deepEqual(calls, [['team', 'report', 3, 2]])
  assert.deepEqual(opened, [decision])
  assert.match(text(), /New version waiting/)
  await act(async () => root.unmount())
  client.clear()
})
