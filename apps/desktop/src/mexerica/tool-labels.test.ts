import assert from 'node:assert/strict'
import test from 'node:test'

import { MESSAGES } from '../i18n/index.ts'
import { stepTitle, toolDisplayName, toolErrorText } from './tool-labels.ts'

test('an internal tool is shown by a plain label, never its server and tool names', () => {
  assert.equal(
    toolDisplayName('select:mcp__nuphos-tools__rename_conversation'),
    'Rename conversation',
  )
  assert.equal(toolDisplayName('mcp__nuphos-tools__nuphos_do_thing'), 'Do thing')
  assert.equal(
    toolDisplayName('select:mcp__nuphos-tools__read_conversation,mcp__x__create_bot'),
    'Read conversation, Create a Bot',
  )
})

test('a name that is not an internal tool is left as it is', () => {
  assert.equal(toolDisplayName('bash'), 'bash')
  assert.equal(toolDisplayName('select:something'), 'select:something')
  assert.equal(stepTitle('Run the build'), 'Run the build')
  assert.equal(stepTitle('Search via Composio'), 'Search via Mexerica Plugins')
})

test('the labels are translated in every language', () => {
  for (const [code, messages] of Object.entries(MESSAGES)) {
    for (const key of ['Rename conversation', 'Naming this task', 'Create a Bot']) {
      assert.ok(messages[key], `${code}: ${key}`)
    }
  }
})

test('an internal tool failure shows its label and "failed", other tools keep their own text', () => {
  assert.equal(
    toolErrorText(
      'select:mcp__nuphos-tools__rename_conversation',
      'raw error',
      'Rename conversation',
    ),
    'Rename conversation failed',
  )
  assert.equal(toolErrorText('bash', 'raw error', 'bash'), 'raw error')
  assert.equal(toolErrorText('mcp__github__create_issue', 'reconnect', 'Create issue'), 'reconnect')
  assert.equal(
    toolErrorText('mcp__github__create_issue', 'Reconnect via Composio', 'Create issue'),
    'Reconnect via Mexerica Plugins',
  )
  assert.equal(toolDisplayName('nuphos-credentials: list_credentials'), 'List credentials')
  assert.equal(
    toolDisplayName('select:Read,mcp__nuphos-tools__rename_conversation'),
    'Read, Rename conversation',
  )
})
