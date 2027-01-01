// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { groupQuestionAgentChoices } from './agentChoices.ts'

import type { ChannelAgent } from '../../api/channel-face'

const agent = (sessionId: string): ChannelAgent => ({
  sessionId,
  title: 'Inventory',
  ownerId: 'person',
  ownerName: 'Lee',
})

function withPause(choice: ChannelAgent): ChannelAgent {
  return { ...choice, groupPause: { paused: true, canPause: true } }
}

test('all three homonyms keep their labels when the middle agent is paused', () => {
  const choices = ['a', 'b', 'c'].map(agent)
  const before = groupQuestionAgentChoices(choices)
  const after = groupQuestionAgentChoices([choices[0]!, withPause(choices[1]!), choices[2]!])

  assert.deepEqual(
    after.eligible.map((choice) => choice.sessionId),
    ['a', 'c'],
  )
  assert.deepEqual(['a', 'b', 'c'].map(after.label), [
    'Inventory · Lee · 1',
    'Inventory · Lee · 2',
    'Inventory · Lee · 3',
  ])
  assert.deepEqual(['a', 'b', 'c'].map(after.label), ['a', 'b', 'c'].map(before.label))
})

test('a pair of homonyms stays distinct when only one can receive a question', () => {
  const { eligible, label } = groupQuestionAgentChoices([withPause(agent('a')), agent('b')])

  assert.deepEqual(
    eligible.map((choice) => choice.sessionId),
    ['b'],
  )
  assert.equal(label('a'), 'Inventory · Lee · 1')
  assert.equal(label('b'), 'Inventory · Lee · 2')
  assert.equal(label('missing'), undefined)
})
