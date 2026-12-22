import assert from 'node:assert/strict'
import test from 'node:test'

import { stopKindOf } from './stopKind.ts'

const user = { role: 'user', parts: [{ type: 'text' }] }
const said = { type: 'text' }
const tool = (toolName: string, state = 'output-available') => ({ type: 'tool', toolName, state })
const reply = (...parts: { type: string }[]) => ({ role: 'assistant', parts })

test('a reply is finished, and an error is failed whatever came before it', () => {
  assert.equal(stopKindOf('finished', [user, reply(tool('bash'), said)]), 'finished')
  assert.equal(stopKindOf('finished', []), 'finished')
  assert.equal(stopKindOf('failed', [user, reply(tool('request_user_decision'))]), 'failed')
})

test('an approval, a question or a plan needs the person, with or without a result', () => {
  for (const part of [
    tool('bash', 'approval-requested'),
    tool('request_user_decision', 'input-available'),
    tool('request_user_decision'),
    tool('mcp__nuphos-tools__request_user_decision'),
    tool('plan_create'),
  ])
    for (const outcome of ['finished', 'ended-while-closed'] as const)
      assert.equal(stopKindOf(outcome, [user, reply(part, said)]), 'needs_you', part.toolName)
})

test('a question already answered in an earlier turn does not count', () => {
  const messages = [reply(tool('request_user_decision')), user, reply(said)]

  assert.equal(stopKindOf('finished', messages), 'finished')
})
