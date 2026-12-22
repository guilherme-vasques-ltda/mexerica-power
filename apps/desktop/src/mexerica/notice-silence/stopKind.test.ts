import assert from 'node:assert/strict'
import test from 'node:test'

import { stopKindOf } from './stopKind.ts'

const user = { role: 'user', parts: [{ type: 'text' }] }
const said = { type: 'text', text: 'Done.' }
const tool = (toolName: string, state = 'output-available') => ({ type: 'tool', toolName, state })
const finished = { kind: 'finished' } as const
const closed = { kind: 'ended-while-closed' } as const
const failed = (cause = 'Boom') => ({ kind: 'failed', cause }) as const
const reply = (...parts: { type: string }[]) => ({ role: 'assistant', parts })

test('a reply is finished and an error is failed', () => {
  assert.equal(stopKindOf(finished, [user, reply(tool('bash'), said)]), 'finished')
  assert.equal(stopKindOf(closed, [user, reply(tool('bash'), said)]), 'finished')
  assert.equal(stopKindOf(finished, []), 'finished')
  assert.equal(stopKindOf(failed(), [user, reply(said)]), 'failed')
})

test('a closed conversation that does not say why it stopped needs the person', () => {
  const older = reply(said)

  // The request to use the computer is not in the transcript, and neither is one that failed to load.
  for (const messages of [[], [older, user], [user, reply(tool('screen'))], [user, reply()]])
    assert.equal(stopKindOf(closed, messages), 'needs_you')
})

test('an error with a question still open, or an AI sign-in that ended, needs the person', () => {
  const asked = reply(tool('request_user_decision'))

  assert.equal(stopKindOf(failed(), [user, asked]), 'needs_you')
  assert.equal(stopKindOf(failed(), [asked, user]), 'failed')
  assert.equal(stopKindOf(failed('login_required'), [user]), 'needs_you')
})

test('an approval, a question or a plan needs the person, with or without a result', () => {
  for (const part of [
    tool('bash', 'approval-requested'),
    tool('request_user_decision', 'input-available'),
    tool('request_user_decision'),
    tool('mcp__nuphos-tools__request_user_decision'),
    tool('plan_create'),
  ])
    for (const outcome of [finished, closed])
      assert.equal(stopKindOf(outcome, [user, reply(part, said)]), 'needs_you', part.toolName)
})

test('a question already answered in an earlier turn does not count', () => {
  const messages = [reply(tool('request_user_decision')), user, reply(said)]

  assert.equal(stopKindOf(finished, messages), 'finished')
})
