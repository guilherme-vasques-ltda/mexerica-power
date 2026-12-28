import assert from 'node:assert/strict'
import { test } from 'node:test'

import { hasLifecycleField } from './api.ts'

import type { AgentConversation } from '../../api/agent-types.ts'
import type { ConversationLifecycleStatus } from './contract.ts'

const status: ConversationLifecycleStatus = {
  lifecycle: { settledAt: null, snoozedUntil: null, wokeReason: null },
  activeAutomations: { loops: 0, triggers: 0 },
}

test('the lifecycle field in a row announces that the server supports the feature', () => {
  const row = { sessionId: 's' } as AgentConversation
  const withLifecycle = { ...row, lifecycle: status.lifecycle }

  assert.equal(hasLifecycleField([row]), false)
  assert.equal(hasLifecycleField([withLifecycle]), true)
  assert.equal(hasLifecycleField(undefined), false)
})
