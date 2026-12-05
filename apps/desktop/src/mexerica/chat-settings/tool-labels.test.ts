import assert from 'node:assert/strict'
import { test } from 'node:test'

import { chatSettingsToolLabel } from './tool-labels.ts'

test('the settings tools show a label, never their raw name', () => {
  assert.match(
    chatSettingsToolLabel('mexerica_settings_read') ?? '',
    /Reading the Mexerica settings/,
  )
  assert.match(
    chatSettingsToolLabel('mcp__nuphos-tools__mexerica_settings_propose') ?? '',
    /Preparing a settings change/,
  )
  assert.equal(chatSettingsToolLabel('bash'), null)
  assert.equal(chatSettingsToolLabel('mexerica_settings_read_more'), null)
})

test('the audit journal names the settings tools by their label too', async () => {
  const { toolNameOf } = await import('../../components/agent/journalEventTool.ts')

  assert.match(
    toolNameOf({ toolName: 'mcp__nuphos-tools__mexerica_settings_propose' }, 'tool'),
    /Preparing a settings change/,
  )
  assert.match(toolNameOf({ toolName: 'bash' }, 'tool'), /Running a command/)
})
