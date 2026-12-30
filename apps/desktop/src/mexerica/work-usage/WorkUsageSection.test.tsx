import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { HomeOperation, HomeResponse } from '../home/contract'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, { configurable: true, value: Reflect.get(dom, key) })
Object.defineProperties(globalThis, {
  window: { configurable: true, value: dom },
  navigator: { configurable: true, value: dom.navigator },
  IS_REACT_ACT_ENVIRONMENT: { configurable: true, value: true },
})

const { QueryClient, QueryClientProvider, notifyManager } = await import('@tanstack/react-query')
const { ResourceMonitorPage } = await import('../resource-monitor/ResourceMonitorPage')
const { createRoot } = await import('react-dom/client')

notifyManager.setScheduler((callback) => queueMicrotask(callback))

const report = {
  asOf: '2027-01-01T02:59:00Z',
  zone: 'America/Sao_Paulo',
  bots: [{ id: 'one', label: 'Agent A' }],
  counts: {
    reportedDoneInMonth: 9,
    fromBeforeMonth: 3,
    createdInMonth: 10,
    createdInMonthDoneNow: 6,
    direct: 4,
    delegated: 5,
    helpRecorded: 1,
    helpUnknown: 8,
    unknownAuthor: 1,
  },
  cost: { knownUsd: 3.25, priced: 1, unpriced: 2 },
}

async function mount(offered: boolean) {
  const calls: { team: string; op: HomeOperation }[] = []

  Object.assign(dom, {
    api: {
      resourceMonitorAvailable: async () => false,
      async mexericaHome(team: string, op: HomeOperation): Promise<HomeResponse> {
        calls.push({ team, op })

        return {
          ok: true,
          value: op.kind === 'capabilities' ? (offered ? { workUsage: 1 } : {}) : report,
        }
      },
    },
  })
  const container = dom.document.createElement('div')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(ResourceMonitorPage, { team: 'team-one', user: 'user-one' }),
      ),
    ),
  )

  return {
    calls,
    container,
    cleanup: async () => {
      await act(() => root.unmount())
      client.clear()
      container.remove()
    },
  }
}

test('uses the resource monitor page on a supporting server even without local readings', async () => {
  const page = await mount(true)

  try {
    const report = page.container.querySelector('section[aria-labelledby]')

    assert.ok(report?.textContent?.includes('9 · 3 created before the month'))
    assert.ok(report?.textContent?.includes('6 of 10'))
    assert.ok(report?.textContent?.includes('USD'))
    assert.ok(report?.textContent?.includes('Without a price (2)'))
    assert.ok(report?.textContent?.includes('1 with unknown authorship'))
    assert.ok(report?.querySelector('[aria-label="Month"]'))
    assert.ok(report?.querySelector('[aria-label="Agent"]'))
    assert.deepEqual(
      page.calls.map(({ team, op }) => [team, op.kind]),
      [
        ['team-one', 'capabilities'],
        ['team-one', 'workUsage'],
      ],
    )
  } finally {
    await page.cleanup()
  }
})

test('an older server leaves the monitor page without the monthly report', async () => {
  const page = await mount(false)

  try {
    assert.equal(page.container.querySelector('section[aria-labelledby]'), null)
    assert.deepEqual(
      page.calls.map(({ op }) => op.kind),
      ['capabilities'],
    )
  } finally {
    await page.cleanup()
  }
})
