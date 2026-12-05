import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mexericaToolLabel, mexericaToolNoun, shownToolLabel } from './tool-labels.ts'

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

test('the noun form names the tool without its raw name', () => {
  assert.equal(mexericaToolNoun('local_exec'), 'Command')
  assert.equal(mexericaToolNoun('mcp__composio__GMAIL_SEND_EMAIL'), 'Mexerica Plugins')
  assert.equal(mexericaToolNoun('mcp__linear__create_issue'), 'Connected app')
  assert.equal(mexericaToolNoun('mexerica_settings_propose'), 'Mexerica settings')
  for (const name of ['render_chart', 'delete_file', 'SomethingNew']) {
    assert.doesNotMatch(mexericaToolNoun(name), raw, name)
  }
})

test('a label that is only an identifier is replaced, a real sentence is kept', () => {
  assert.equal(shownToolLabel('bash', 'bash'), 'Running a command')
  assert.equal(
    shownToolLabel('mcp__composio__GMAIL_SEND_EMAIL', 'mcp__composio__GMAIL_SEND_EMAIL'),
    'Using Mexerica Plugins',
  )
  assert.equal(shownToolLabel('render_chart', 'something'), 'Using a tool')
  assert.equal(shownToolLabel('Restarting the deployment', 'bash'), 'Restarting the deployment')
  assert.equal(shownToolLabel('Executando local_exec', 'local_exec'), 'Running a command')
  for (const name of ['WebFetch', 'TodoWrite', 'MultiEdit']) {
    assert.doesNotMatch(shownToolLabel(`Executando ${name}`, name), new RegExp(name, 'u'), name)
  }
  assert.equal(shownToolLabel('Abrindo Render_Chart.', 'render_chart'), 'Using a tool')
  assert.equal(shownToolLabel('Editing config_file.ts', 'Edit'), 'Editing config_file.ts')
  assert.equal(
    shownToolLabel('Executando mcp__linear__create_issue', 'mcp__linear__create_issue'),
    'Using a connected app',
  )
})
