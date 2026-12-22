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

test('a reported plan is not a tool call, so a follow-up that only reported one is still empty', () => {
  const plan = {
    ...result,
    parts: [
      { type: 'tool-TodoWrite', toolCallId: 'acp-plan-1', state: 'output-available' },
      { type: 'tool', toolName: 'TodoWrite', toolCallId: 'acp-plan-2', state: 'output-available' },
    ],
  }
  const legitimate = {
    ...result,
    parts: [{ type: 'tool-TodoWrite', toolCallId: 'toolu-1', state: 'output-available' }],
  }
  const first = [human, result, followup, plan]

  expect(emptyFollowups(first, matches)).toBe(1)
  expect(emptyFollowups([...first, followup, plan], matches)).toBe(2)
  expect(emptyFollowups([...first, followup, legitimate], matches)).toBe(0)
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
