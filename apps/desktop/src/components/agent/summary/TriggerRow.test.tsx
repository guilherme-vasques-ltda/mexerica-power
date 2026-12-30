import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentTrigger } from '../../../api/agent-trigger-types'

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

const { createRoot } = await import('react-dom/client')
const { TriggerRow } = await import('./TriggerRow')

const HINT =
  'This automation uses only the incoming text. For the Agent to act, write what it should do, for example: Do what the text below asks.'
const SIGN = 'Only the incoming text'

const trigger: AgentTrigger = {
  id: 'trg-1',
  userId: 'u-1',
  name: 'Inbox',
  triggerType: 'webhook',
  messageTemplate: '{{payload}}',
  enabled: true,
  canManage: true,
  nextRunAt: '2026-12-01T01:00:00Z',
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
}

async function mount(row: AgentTrigger, open: boolean) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(
      createElement(TriggerRow, {
        trigger: row,
        teamId: 'demo',
        open,
        busy: false,
        onToggleOpen: () => {},
        onToggle: () => {},
      }),
    )
  })

  return { text: container.textContent ?? '', unmount: () => act(() => root.unmount()) }
}

test('an event-only message gets the sign on its row and the hint by what it sends', async () => {
  const closed = await mount({ ...trigger, eventOnlyMessage: true }, false)

  assert.ok(closed.text.includes(SIGN), closed.text)
  assert.ok(!closed.text.includes(HINT), 'the closed row keeps only the short sign')
  await closed.unmount()

  const open = await mount({ ...trigger, eventOnlyMessage: true }, true)

  assert.ok(open.text.includes(HINT), open.text)
  assert.ok(open.text.includes('{{payload}}'), 'what it sends stays shown above the hint')
  await open.unmount()
})

test('without the field, as from an older server or with the setting off, nothing shows', async () => {
  for (const row of [trigger, { ...trigger, eventOnlyMessage: false }]) {
    const open = await mount(row, true)

    assert.ok(!open.text.includes(SIGN), open.text)
    assert.ok(!open.text.includes(HINT), open.text)
    await open.unmount()
  }
})

test('waiting requests show a count and an opportunity, without a completion claim', async () => {
  const heldView = { count: 2, nextEligibleAt: new Date(Date.now() + 60_000).toISOString() }
  const row = await mount({ ...trigger, heldView }, false)

  assert.ok(row.text.includes('Waiting at last check · 2'), row.text)
  assert.ok(row.text.includes('Could run from'), row.text)
  assert.ok(!row.text.includes('Completed'), row.text)
  await row.unmount()
})

test('unknown opportunities show only the count, and paused or old triggers hide the line', async () => {
  const count = await mount({ ...trigger, heldView: { count: 1 } }, true)

  assert.ok(count.text.includes('Waiting at last check · 1'), count.text)
  assert.ok(!count.text.includes('Could run from'), count.text)
  await count.unmount()

  const older = await mount(
    {
      ...trigger,
      heldView: { count: 2, nextEligibleAt: '2020-12-01T01:00:00Z' },
    },
    false,
  )

  assert.ok(older.text.includes('Waiting at last check · 2'), older.text)
  assert.ok(!older.text.includes('Could run from'), older.text)
  await older.unmount()

  for (const row of [trigger, { ...trigger, enabled: false, heldView: { count: 3 } }]) {
    const absent = await mount(row, false)

    assert.ok(!absent.text.includes('Waiting at last check'), absent.text)
    await absent.unmount()
  }
})
