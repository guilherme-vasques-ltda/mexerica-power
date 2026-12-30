import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentTrigger, AgentTriggerNewsRun } from '../../../api/agent-trigger-types'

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

  return { container, text: container.textContent ?? '', unmount: () => act(() => root.unmount()) }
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

const quietTrigger: AgentTrigger = {
  ...trigger,
  name: 'Stock check',
  triggerType: 'cron',
  cronExpression: '0 9 * * 1-5',
  notifyMode: 'news',
}

const newsRun = (day: number, result?: AgentTriggerNewsRun['result']): AgentTriggerNewsRun => ({
  id: String(day),
  at: `2026-12-${day}T09:00:00Z`,
  result,
})

const reason = 'The workshop still has enough paper.'
const newsRuns = [
  newsRun(10, 'failed'),
  newsRun(11, 'failed'),
  newsRun(12, 'news'),
  { ...newsRun(13, 'no-news'), reason },
  newsRun(14, 'no-news'),
  newsRun(15, 'failed'),
  newsRun(16),
]

test('only quiet automations with recorded runs show a summary', async () => {
  for (const notifyMode of [undefined, 'always'] as const) {
    const page = await mount({ ...quietTrigger, notifyMode, newsRuns }, true)

    assert.doesNotMatch(page.text, /Latest runs|No runs yet/)
    assert.equal(page.container.querySelector('[aria-label="Latest runs"]'), null)
    await page.unmount()
  }

  for (const newsRuns of [undefined, []]) {
    for (const expanded of [false, true]) {
      const page = await mount({ ...quietTrigger, newsRuns }, expanded)

      assert.doesNotMatch(page.text, /Latest runs|No runs yet/)
      assert.equal(page.container.querySelector('[aria-label="Latest runs"]'), null)
      await page.unmount()
    }
  }

  const one = await mount({ ...quietTrigger, newsRuns: [newsRun(12, 'no-news')] }, false)

  assert.match(one.text, /Latest runs · Completed \(1\)/)
  assert.doesNotMatch(one.text, /\(0\)|Ran, nothing new/)
  await one.unmount()
})

test('counts and expanded results use the same latest five runs', async () => {
  const row = { ...quietTrigger, newsRuns }
  const closed = await mount(row, false)

  assert.match(closed.text, /Latest runs · Completed \(3\) · Failed \(1\) · Unconfirmed \(1\)/)
  assert.doesNotMatch(closed.text, /Ran, nothing new|The workshop/)
  assert.equal(
    closed.container.querySelector('button[aria-expanded]')?.getAttribute('aria-expanded'),
    'false',
  )
  await closed.unmount()

  const opened = await mount(row, true)
  const toggle = opened.container.querySelector('button[aria-expanded]')
  const list = opened.container.querySelector('[aria-label="Latest runs"]')

  assert.equal(toggle?.getAttribute('aria-expanded'), 'true')
  assert.equal(list?.parentElement?.parentElement?.id, toggle?.getAttribute('aria-controls'))
  assert.deepEqual(
    Array.from(list?.querySelectorAll('time') ?? [], (time) => time.getAttribute('datetime')),
    newsRuns
      .slice(-5)
      .toReversed()
      .map(({ at }) => at),
  )
  assert.deepEqual(
    Array.from(list?.children ?? [], (li) => li.textContent?.split(' · ').at(-1)),
    [
      'Result not recorded',
      'Did not finish',
      'Ran, nothing new',
      `Ran, nothing new${reason}`,
      'Ran, with news',
    ],
  )
  assert.equal(list?.querySelector('[dir="auto"]')?.textContent, reason)
  await opened.unmount()

  const redacted = await mount(
    {
      ...row,
      canManage: true,
      newsRuns: newsRuns.map(({ id, at, result }) => ({ id, at, result })),
    },
    true,
  )

  assert.match(redacted.text, /Ran, nothing new/)
  assert.doesNotMatch(redacted.text, /The workshop/)
  await redacted.unmount()
})
