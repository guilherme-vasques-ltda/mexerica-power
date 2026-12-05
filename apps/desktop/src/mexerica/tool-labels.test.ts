import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mexericaToolLabel } from './tool-labels.ts'

const raw = /mcp__|__|[a-z]_[a-z]/u

test('runtime tools are named by what they do', () => {
  assert.match(mexericaToolLabel('Read'), /Reading a file/)
  assert.match(mexericaToolLabel('MultiEdit'), /Editing a file/)
  assert.match(mexericaToolLabel('local_exec'), /Running a command/)
  assert.match(mexericaToolLabel('Grep'), /Searching files/)
  assert.match(mexericaToolLabel('WebFetch'), /Opening a web page/)
  assert.match(mexericaToolLabel('WebSearch'), /Searching the web/)
  assert.match(mexericaToolLabel('Task'), /Running a subtask/)
  assert.match(mexericaToolLabel('TodoWrite'), /Updating the to-do list/)
})

test('a connected app never shows its server or tool name', () => {
  assert.match(mexericaToolLabel('mcp__composio__GMAIL_SEND_EMAIL'), /Using Mexerica Plugins/)
  assert.match(mexericaToolLabel('mcp__linear__create_issue'), /Using a connected app/)
})

test('any other tool gets a plain label, never its raw name', () => {
  for (const name of ['render_chart', 'cost_panel_create', 'mcp__x__y', 'SomethingNew']) {
    const label = mexericaToolLabel(name)

    assert.doesNotMatch(label, raw, name)
    assert.ok(!label.includes(name), name)
  }
  assert.match(mexericaToolLabel('mexerica_settings_read'), /Reading the Mexerica settings/)
})
