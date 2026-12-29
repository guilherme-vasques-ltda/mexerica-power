import assert from 'node:assert/strict'
import { test } from 'node:test'

import { initialRequest, isOwnedWork } from './initial-request.ts'

import type { AgentConversation } from '../../api/agent-types.ts'
import type { Message } from '../../components/agent/panel/model.ts'

const text = 'Prepare a graph. '.repeat(40) + 'Only count closed requests.'
const metadata = {
  version: 1 as const,
  source: 'nuphos' as const,
  sender: { type: 'user' as const, id: 'owner', displayName: 'Owner' },
  sentAt: '2026-01-01',
}
const message: Message = {
  id: 'first',
  role: 'user',
  parts: [
    { type: 'text', text },
    { type: 'reasoning', text: 'private system detail' },
    { type: 'text', text: 'Include the source.' },
  ],
  metadata,
}

test('reads the entire visible request at index zero and never uses the latest request or short preview', () => {
  const result = initialRequest(
    {
      first: 0,
      messages: [message, { ...message, id: 'later', parts: [{ type: 'text', text: 'Later' }] }],
    },
    'owner',
  )

  assert.equal(result, text + '\n\nInclude the source.')
  assert.match(result!, /Only count closed requests/)
  assert.doesNotMatch(result!, /private system detail|Later/)
})

test('missing origin, external actors and noninitial windows never stand in for the initial request', () => {
  const changes: Partial<Message>[] = [
    { role: 'assistant' },
    { metadata: undefined },
    { metadata: { ...metadata, sender: { ...metadata.sender, id: 'someone-else' } } },
    { metadata: { ...metadata, source: 'slack' } },
    { turnOrigin: 'autonomous' },
    { turnKind: 'plan-approval' },
  ]

  for (const change of changes)
    assert.equal(initialRequest({ first: 0, messages: [{ ...message, ...change }] }, 'owner'), null)
  assert.equal(initialRequest({ first: 0, messages: [] }, 'owner'), null)
  assert.equal(initialRequest({ first: 1, messages: [message] }, 'owner'), null)
})

test('channels and work in other teams are excluded', () => {
  const row = { teamId: 'team', isOwner: true, owner: { id: 'owner' } } as AgentConversation

  assert.equal(isOwnedWork(row, 'team', 'owner'), true)
  assert.equal(isOwnedWork(row, 'another', 'owner'), false)
  assert.equal(isOwnedWork({ ...row, kind: 'channel' }, 'team', 'owner'), false)
  assert.equal(isOwnedWork({ ...row, isOwner: false }, 'team', 'owner'), false)
})
