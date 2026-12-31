import assert from 'node:assert/strict'
import { test } from 'node:test'

import { shownLocalAgentLabel, shownMovedAgentLabel } from './localAgentLabel.ts'

test('the server English join becomes a dot between the agent and its computer', () => {
  assert.equal(shownLocalAgentLabel('Codex in Work laptop', 'Work laptop'), 'Codex · Work laptop')
  assert.equal(shownLocalAgentLabel('OpenCode in Studio', ' Studio '), 'OpenCode · Studio')
})

test('any other label is left as it is', () => {
  assert.equal(shownLocalAgentLabel('Team Claude', undefined), 'Team Claude')
  assert.equal(shownLocalAgentLabel('Codex in Work laptop', 'Studio'), 'Codex in Work laptop')
  assert.equal(shownLocalAgentLabel(' in Studio', 'Studio'), ' in Studio')
  assert.equal(shownLocalAgentLabel('Work laptop', 'Work laptop'), 'Work laptop')
})

test('a line in the history shows a computer agent with the dot, and a cloud one as named', () => {
  assert.equal(
    shownMovedAgentLabel({ runtimeId: 'local_u1_d1', label: 'Claude Code in Notebook da Ana' }),
    'Claude Code · Notebook da Ana',
  )
  assert.equal(
    shownMovedAgentLabel({ runtimeId: 'cloud1', label: 'Agent in charge' }),
    'Agent in charge',
  )
  assert.equal(shownMovedAgentLabel({ label: 'Agent in charge' }), 'Agent in charge')
})
