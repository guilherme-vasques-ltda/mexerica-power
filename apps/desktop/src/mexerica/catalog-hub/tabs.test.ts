import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  createWorkspaceState,
  selectMainPageTab,
} from '../../app/workspace/store/workspaceState.ts'
import { createWorkspaceStore } from '../../app/workspace/store/workspaceStore.ts'
import { createWorkspaceTab } from '../../app/workspaceTabFactory.ts'
import { navigationFromAppPath } from '../../lib/appRoutes.ts'
import { isFullWidthTeamPage, isTeamManagementKey } from '../../lib/teamOverviewNav.ts'

import { CATALOG_TABS, catalogTabOf } from './tabs.ts'

const TEAM = 'aaaaaaaaaaaaaaaaaaaaaaaa'

test('old and new addresses each open their own Catalog tab', () => {
  const tabAt = (path: string) =>
    catalogTabOf(navigationFromAppPath(`/teams/${TEAM}/${path}`)?.active ?? '')

  assert.equal(tabAt('connectors'), 'team.integrations')
  assert.equal(tabAt('settings/integrations'), 'team.integrations')
  assert.equal(tabAt('plugins'), 'team.plugins')
  assert.equal(tabAt('device-apps'), 'team.deviceApps')
  assert.equal(tabAt('marketplace'), 'team.marketplace')
  assert.equal(tabAt('mail'), null)
  assert.equal(catalogTabOf('team.accounts'), 'team.integrations')
})

test('every Catalog tab opens as a full main page, so the tabs stay in place', () => {
  assert.ok(isTeamManagementKey('team.marketplace'))
  assert.ok(isTeamManagementKey('team.deviceApps'))
  for (const tab of [...CATALOG_TABS, 'team.accounts']) assert.ok(isFullWidthTeamPage(tab), tab)
})

test('Back walks the Catalog tabs and returns to the connector that was open', () => {
  const store = createWorkspaceStore(createWorkspaceState(), { createTab: createWorkspaceTab })
  const { actions } = store
  const aws = { provider: 'aws' as const, connectorId: 'c-1', name: 'Prod' }

  actions.retainTeams([TEAM], TEAM)
  actions.openMainPage(TEAM, (tab) => ({ ...tab, active: 'team.integrations' }))
  actions.updateActiveTab((tab) => ({ ...tab, connectorDetail: aws }))
  actions.updateActiveTab((tab) => ({ ...tab, active: 'team.plugins' }))
  actions.updateActiveTab((tab) => ({ ...tab, active: 'team.marketplace' }))
  const history = selectMainPageTab(store.getState())?.navHistory ?? []

  assert.deepEqual(
    history
      .slice(-4)
      .map((step) => [step.active, step.connectorDetail?.name ?? null])
      .map(([active, name]) =>
        active === 'team.integrations' ? `${String(active)}:${String(name)}` : active,
      ),
    ['team.integrations:null', 'team.integrations:Prod', 'team.plugins', 'team.marketplace'],
  )
})
