import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { TeamRole } from '../../types'
import type { NuphosDashboard } from '../schema'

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

const left: NuphosDashboard = {
  id: 'd1',
  teamId: 't1',
  name: 'Release health',
  layout: [],
  timeRange: {
    periodStart: '2026-10-21T00:00:00.000Z',
    periodEnd: '2026-11-19T23:59:59.999Z',
    granularity: 'day',
  },
  cadence: null,
  nextRefreshAt: null,
  lastScheduledRefreshAt: null,
  visibility: 'personal',
  createdBy: 'gone',
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-11-19T00:00:00.000Z',
}
let role: TeamRole = 'ADMINISTRATOR'

mock.module('../../hooks/useTeamRole', () => ({ useTeamRole: () => role }))
mock.module('./useDashboardMenuItems', () => ({ useDashboardMenuItems: () => () => [] }))
Object.defineProperty(dom, 'api', {
  value: {
    dashboardsFormerMembers: async () => [left],
    atlasListTeamMembers: async () => [{ id: 'gone', name: 'Ana' }],
  },
})

const { DashboardListPage } = await import('./DashboardListPage')
const { createRoot } = await import('react-dom/client')

async function shown(as: TeamRole) {
  role = as
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(
      createElement(DashboardListPage, {
        teamId: 't1',
        loading: false,
        dashboards: [],
        setDashboards: () => {},
        visibleDashboards: [],
        dashboardToDelete: null,
        setDashboardToDelete: () => {},
        createDashboard: async () => {},
        deleteDashboard: async () => {},
        onOpenAgentChat: () => {},
      }),
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  const text = container.textContent ?? ''

  await act(() => root.unmount())
  container.remove()

  return text
}

test('an Administrator with no dashboards still sees those of former members', async () => {
  const text = await shown('ADMINISTRATOR')

  assert.match(text, /Personal dashboards of former members/u)
  assert.match(text, /Create dashboard/u)
})

test('anyone else with no dashboards sees only the invitation to create one', async () => {
  const text = await shown('EDITOR')

  assert.doesNotMatch(text, /former members/u)
  assert.match(text, /Create dashboard/u)
})
