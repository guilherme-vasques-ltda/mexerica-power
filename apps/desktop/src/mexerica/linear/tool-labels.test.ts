import assert from 'node:assert/strict'
import test from 'node:test'

import { loadAllLocalesForTest } from '../../i18n/loadAllLocalesForTest.ts'
import { toolDisplayName } from '../tool-labels.ts'

const MESSAGES = loadAllLocalesForTest()

test('native Linear read tools are shown by translated labels in every language', () => {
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
})
