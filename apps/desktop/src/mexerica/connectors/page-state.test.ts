import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createWorkspaceTab } from '../../app/workspaceTabFactory.ts'

import { connectorsPageChange } from './page-state.ts'

const tab = { ...createWorkspaceTab('team-1'), active: 'team.integrations' }
const aws = { provider: 'aws' as const, connectorId: 'c-1', name: 'Prod' }

test('opening and leaving a connector are steps Back returns from', () => {
  const open = connectorsPageChange(tab, { detail: aws })

  assert.equal(open.history, 'record')
  assert.deepEqual(open.apply(tab).connectorDetail, aws)

  const opened = open.apply(tab)
  const leave = connectorsPageChange(opened, { detail: null })

  assert.equal(leave.history, 'record')
  assert.equal(leave.apply(opened).connectorDetail, null)
})

test('a connector name arriving or the add list opening rewrites the current step', () => {
  const opened = connectorsPageChange(tab, { detail: aws }).apply(tab)
  const renamed = connectorsPageChange(opened, { detail: { ...aws, name: 'Production' } })

  assert.equal(renamed.history, 'replace')
  assert.equal(renamed.apply(opened).connectorDetail?.name, 'Production')

  const add = connectorsPageChange(tab, { addIntegrationOpen: true })

  assert.equal(add.history, 'replace')
  assert.equal(add.apply(tab).addIntegrationOpen, true)
  assert.equal(add.apply(tab).connectorDetail, tab.connectorDetail)
})
