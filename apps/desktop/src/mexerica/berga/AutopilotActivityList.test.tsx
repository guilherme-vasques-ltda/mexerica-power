// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { parseAutopilotActivity } from './parse-autopilot'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  document: dom.document,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { AutopilotActivityList } = await import('./AutopilotActivityList')
const entry = {
  id: 'one',
  proposalId: 'b'.repeat(64),
  sessionId: 'stalled',
  taskTitle: 'Check the registrations',
  reasonCode: 'transient_failure',
  mode: 'auto',
  outcome: 'refused_policy',
  createdAt: '2026-12-28T14:00:00.000Z',
  detailCode: 'repeated_block_threshold',
}

test('explains only the repeated automatic refusal and opens the right task once', async () => {
  const activity = parseAutopilotActivity({
    entries: [
      entry,
      { ...entry, id: 'two', sessionId: 'other', detailCode: 'unknown' },
      { ...entry, id: 'three', detailCode: undefined },
      { ...entry, id: 'four', mode: 'assisted' },
      { ...entry, id: 'five', outcome: 'refused_budget' },
    ],
  })
  const opened: string[] = []
  const host = document.createElement('div')
  const root = createRoot(host)

  await act(async () => {
    root.render(
      <AutopilotActivityList
        activity={activity}
        isPending={false}
        isError={false}
        onRetry={() => assert.fail('unexpected retry')}
        onOpenSession={(id) => opened.push(id)}
      />,
    )
  })
  try {
    const rows = host.querySelectorAll('li')

    assert.equal(rows.length, 5)
    assert.match(rows[0]!.textContent!, /three attempts.*Open the job to guide the Agent/)
    for (const row of Array.from(rows).slice(1, 4)) {
      assert.match(row.textContent!, /Held for review/)
      assert.doesNotMatch(row.textContent!, /three attempts|unknown|repeated_block_threshold/)
    }
    assert.match(rows[4]!.textContent!, /daily reply limit reached/)
    assert.deepEqual(opened, [])
    const button = rows[0]!.querySelector('button')

    assert.ok(button)
    await act(async () => button.click())
    assert.deepEqual(opened, ['stalled'])
  } finally {
    await act(async () => root.unmount())
  }
})
