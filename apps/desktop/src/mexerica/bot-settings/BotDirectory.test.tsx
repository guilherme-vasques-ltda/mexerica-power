import assert from 'node:assert/strict'

import { notifyManager, QueryClient } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { InstructionContextEdit } from '../../types/instructions'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

notifyManager.setScheduler(queueMicrotask)
const client = new QueryClient()
const group = { title: 'Sales', scope: 'group', sessionId: 'sales', text: 'Weekly summary' }
const saved: InstructionContextEdit[] = []

mock.module('../../lib/query/client', () => ({ queryClient: client }))
mock.module('../../components/ui/toast', () => ({ toast: { success: () => {} } }))
mock.module('../../views/settings/useAdminName', () => ({ useAdminName: () => null }))
mock.module('../berga/queries', () => ({ useBergaEnabled: () => true }))
mock.module('../berga/director/DirectorEntry', () => ({ DirectorEntry: () => null }))
mock.module('../berga/shell', () => ({ useOpenBergaChat: () => ({}) }))
mock.module('../../api', () => ({
  api: {
    atlasInstructionContext: async (team: string) =>
      team === 'old'
        ? null
        : [{ title: 'Berga', scope: 'berga', sessionId: 'ceo', text: 'Daily plan' }, { ...group }],
    atlasSaveInstructionContext: async (_team: string, edit: InstructionContextEdit) => {
      saved.push(edit)
      group.text = edit.text

      return { text: edit.text }
    },
  },
}))

const { createRoot } = await import('react-dom/client')
const { BotDirectory } = await import('./BotDirectory')

test('shows group and coordinator preferences, saves a group without changing Berga and supports older servers', async () => {
  const body = dom.document.body
  const root = createRoot(body as unknown as HTMLElement)
  const render = (teamId: string) =>
    act(async () => {
      root.render(
        <BotDirectory key={teamId} teamId={teamId} userId="me">
          Lia
        </BotDirectory>,
      )
    })
  const click = (text: string) =>
    act(async () => {
      const button = [...body.querySelectorAll('button')].find(
        (b) => b.textContent === text || b.getAttribute('aria-label') === text,
      )

      assert.ok(button, text)
      button.click()
    })

  await render('team')
  assert.ok(body.textContent.includes('Lia'))
  await click('Global rules')
  assert.ok(body.textContent.includes('Read only'))
  await act(() => body.querySelector('summary')!.click())
  await click('Edit · Berga')
  assert.equal(body.querySelector('textarea')?.value, 'Daily plan')
  await click('Cancel')
  await click('Channels')
  await click('Edit · Sales')
  const field = body.querySelector('textarea')!

  await act(() => {
    Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(
      field,
      'Today',
    )
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  await click('Save changes')
  assert.deepEqual(saved, [
    { sessionId: 'sales', scope: 'group', previous: 'Weekly summary', text: 'Today' },
  ])
  assert.ok(body.textContent.includes('Today'))
  assert.ok(body.textContent.includes('Daily plan'))
  await render('old')
  assert.ok(!body.textContent.includes('Sales'))
  assert.ok(body.textContent.includes('Lia'))
  await act(() => root.unmount())
  client.clear()
})
