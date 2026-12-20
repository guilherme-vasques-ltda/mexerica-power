import { expect, test } from 'bun:test'

import { systemSender } from '@/lib/agent/message-system-sender'

import { emptyFollowups, filterAutomaticFollowups } from './continuation'

const automation = systemSender('test-followup', 'Example')
const followup = { role: 'user' as const, parts: [], metadata: automation }
const human = { role: 'user' as const, parts: [] }
const result = { role: 'assistant' as const, parts: [{ type: 'text', text: 'Ainda não.' }] }
const tool = {
  ...result,
  parts: [{ type: 'tool-read', toolCallId: 'fresh', state: 'output-available' }],
}
const matches = (input: { metadata?: typeof automation }) => input.metadata === automation

test('counts executions, not batched inputs or background output, and resets on a tool call', () => {
  const first = [human, result, followup, followup, result]

  expect(emptyFollowups(first, matches)).toBe(1)
  expect(emptyFollowups([...first, followup, result], matches)).toBe(2)
  expect(emptyFollowups([...first, followup, tool, followup, result], matches)).toBe(1)
  expect(
    emptyFollowups([...first, { ...tool, turnOrigin: 'autonomous' }, followup, result], matches),
  ).toBe(1)
  expect(emptyFollowups([...first, followup, human, result, followup, result], matches)).toBe(1)
  expect(emptyFollowups([...first, followup], matches)).toBe(1)
})

test('keeps genuine human and explicit non-continuation inputs without using the todo store', async () => {
  const scope = { teamId: 'team', userId: 'owner', sessionId: 'task' }
  const explicit = { ...followup, metadata: systemSender('approved-task', 'Example') }
  const humanInput = { ...human, metadata: undefined }

  expect(await filterAutomaticFollowups(scope, [], [explicit, humanInput])).toEqual([
    explicit,
    humanInput,
  ])
})
