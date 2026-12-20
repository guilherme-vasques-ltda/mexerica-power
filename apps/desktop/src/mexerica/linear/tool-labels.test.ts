import assert from 'node:assert/strict'
import test from 'node:test'

import { loadAllLocalesForTest } from '../../i18n/loadAllLocalesForTest.ts'
import { toolDisplayName } from '../tool-labels.ts'

const MESSAGES = loadAllLocalesForTest()

test('native Linear read and write tools are shown by translated labels in every language', () => {
  const labels = {
    linear_accounts: 'See Linear accounts',
    linear_search_issues: 'Search Linear issues',
    linear_get_issue: 'Read a Linear issue',
    linear_list_comments: 'Read Linear comments',
    linear_my_issues: 'See my Linear issues',
    linear_team_context: 'Read Linear team',
    linear_list_projects: 'List Linear projects',
    linear_get_project: 'Read a Linear project',
    linear_list_cycles: 'List Linear cycles',
    linear_create_issue: 'Create a Linear issue',
    linear_create_label: 'Create a Linear label',
    linear_project_update: 'Post a Linear project update',
    linear_comment: 'Comment on a Linear issue',
    linear_update_issue: 'Change a Linear issue',
    linear_set_status: 'Change Linear issue status',
    linear_set_labels: 'Change Linear issue labels',
    linear_set_cycle_project: 'Move Linear issue',
    linear_link_pr: 'Link a pull request to Linear',
    linear_relate_issues: 'Relate Linear issues',
    linear_link_conversation: 'Link Linear issue to conversation',
  }

  for (const [tool, label] of Object.entries(labels)) {
    assert.equal(toolDisplayName(`mcp__nuphos-tools__${tool}`), label)
    assert.equal(toolDisplayName(`select:mcp__nuphos-tools__${tool}`), label)
    for (const [code, messages] of Object.entries(MESSAGES)) {
      assert.ok(messages[label], `${code}: ${label}`)
    }
  }
  assert.equal(MESSAGES['pt-BR']['See Linear accounts'], 'Ver contas do Linear')
  assert.equal(MESSAGES['pt-BR']['Read a Linear issue'], 'Ler uma issue do Linear')
  assert.equal(MESSAGES['pt-BR']['Create a Linear issue'], 'Criar uma issue no Linear')
  assert.equal(
    MESSAGES['pt-BR']['Link Linear issue to conversation'],
    'Vincular issue do Linear à conversa',
  )
})
