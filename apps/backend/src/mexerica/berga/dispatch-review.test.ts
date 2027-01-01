import { expect, test } from 'bun:test'

import { delegationRevision } from './dispatch-review'

test('the reviewed revision changes with the recipient, instructions, access, deadline or dependencies', () => {
  const step = { botId: 'a', title: 'Review', prompt: 'Check', dependsOn: [0] }
  const bot = {
    sessionId: 'a',
    title: 'Agent',
    instructions: 'Original',
    agentRuntime: undefined,
    credentialAccess: undefined,
  }
  const deps = [{ botId: 'b', title: 'Draft' }]
  const revision = delegationRevision(step, bot, 'Friday', deps)

  expect(delegationRevision(step, bot, 'Friday', deps)).toBe(revision)
  expect(delegationRevision({ ...step, prompt: 'Changed' }, bot, 'Friday', deps)).not.toBe(revision)
  expect(delegationRevision(step, { ...bot, sessionId: 'other' }, 'Friday', deps)).not.toBe(
    revision,
  )
  expect(delegationRevision(step, { ...bot, instructions: 'Changed' }, 'Friday', deps)).not.toBe(
    revision,
  )
  expect(delegationRevision(step, bot, 'Monday', deps)).not.toBe(revision)
  expect(delegationRevision(step, bot, 'Friday', [{ ...deps[0]!, title: 'Changed' }])).not.toBe(
    revision,
  )
})
