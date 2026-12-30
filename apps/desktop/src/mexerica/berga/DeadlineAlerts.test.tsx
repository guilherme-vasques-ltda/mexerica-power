import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ProjectOperation } from '../projects/contract'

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
notifyManager.setScheduler(queueMicrotask)

const copied: string[] = []
const opened: unknown[][] = []
const calls: ProjectOperation['kind'][] = []
const item = {
  projectId: 'project',
  noteId: 'decision',
  projectName: 'Store',
  checkId: 'check',
  canManage: true,
  status: 'divergent',
  expected: '2027-02-05T18:00:00-03:00',
  items: [
    {
      id: 'draft',
      title: 'Draft offer',
      revision: 1,
      status: 'divergent',
      value: '2027-02-05T20:00:00-03:00',
      line: 2,
    },
    null,
  ],
}
let revalidated: unknown = item
let items = [item]

Object.defineProperty(dom.navigator, 'clipboard', {
  value: {
    writeText: async (value: string) => {
      copied.push(value)
    },
  },
})
Object.assign(dom, {
  api: {
    mexericaProjects: async (_teamId: string, op: ProjectOperation) => {
      calls.push(op.kind)
      if (op.kind === 'readDeliveryCheck')
        return revalidated
          ? { ok: true, value: revalidated }
          : { ok: false, status: 403, message: 'Forbidden' }

      return { ok: true, value: { items } }
    },
  },
})
mock.module('../projects/queries', () => ({ useCapability: () => true }))
mock.module('../projects-area/deliverables/navigation', () => ({
  openDeliverablesPage: (...args: unknown[]) => opened.push(args),
}))
mock.module('../../components/ui/toast', () => ({
  toast: { apiError() {}, error() {}, success() {} },
}))

const { DeadlineAlerts } = await import('./DeadlineAlerts')
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')

async function settle() {
  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
}

test('Tower opens or prepares a request only for a freshly confirmed divergence', async () => {
  const node = dom.document.createElement('div')

  dom.document.body.append(node)
  const root = createRoot(node as unknown as HTMLElement)
  const click = async (label: string) => {
    const button = Array.from(node.querySelectorAll('button')).find(
      (element) => element.textContent === label,
    )

    assert.ok(button, label)
    await act(async () => button.click())
    await settle()
  }

  try {
    await act(async () => root.render(<DeadlineAlerts teamId="team" userId="person" />))
    await settle()
    assert.match(node.textContent ?? '', /Draft offer/)
    assert.match(node.textContent ?? '', /Not verified/)
    assert.match(node.textContent ?? '', /UTC-03:00/)
    assert.doesNotMatch(node.textContent ?? '', /T20:00:00/)
    await click('Copy request')
    assert.equal(copied.length, 1)
    assert.match(copied[0] ?? '', /18:00:00-03:00/)
    await click('Open')
    assert.deepEqual(opened, [['team', 'project', 'draft']])
    revalidated = { ...item, canManage: false }
    await click('Copy request')
    assert.equal(copied.length, 1)
    revalidated = { ...item, items: [{ ...item.items[0], revision: 2 }, null] }
    await click('Open')
    assert.equal(opened.length, 1)
    revalidated = undefined
    items = []
    await click('Open')
    assert.equal(opened.length, 1)
    assert.doesNotMatch(node.textContent ?? '', /Draft offer/)
    assert.equal(calls.filter((kind) => kind === 'readDeliveryCheck').length, 5)
  } finally {
    await act(async () => root.unmount())
    queryClient.clear()
    await dom.happyDOM.close()
  }
})
