import assert from 'node:assert/strict'
import { test } from 'node:test'

import { shownLocalAgentLabel } from './localAgentLabel.ts'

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
