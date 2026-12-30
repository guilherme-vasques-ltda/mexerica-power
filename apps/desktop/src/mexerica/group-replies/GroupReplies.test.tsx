// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { GroupReplies } from './GroupReplies'
import { groupReplyStatuses } from './status'

import type { AgentMessageMetadata, AgentPersistedMessage, ChannelAgent } from '../../api'

const agents: ChannelAgent[] = [
  { sessionId: 'a', title: 'Finance', ownerId: 'x' },
  { sessionId: 'b', title: 'Logistics', ownerId: 'y', presence: { state: 'online' } },
  { sessionId: 'c', title: 'Operations', ownerId: 'z' },
]

test('only shows Agents whose names can be distinguished', () => {
  const request = post('request', 'user', 'me', { groupRequestAgentIds: ['a', 'b', 'c', 'd'] })
  const reply = post('reply', 'agent', 'c', { groupResponseTo: request.id })
  const sameNames: ChannelAgent[] = [
    { sessionId: 'a', title: 'Review', ownerId: 'x', ownerName: 'Ana' },
    { sessionId: 'b', title: 'Review', ownerId: 'x', ownerName: 'Ana' },
    { sessionId: 'c', title: 'Review', ownerId: 'y', ownerName: 'Ben' },
    { sessionId: 'd', title: 'Review', ownerId: 'z' },
  ]

  expect(groupReplyStatuses([request, reply], sameNames).get(request.id)).toEqual([
    { agentId: 'c', name: 'Review (Ben)', responseId: reply.id },
  ])
  expect(groupReplyStatuses([request, reply], sameNames.slice(0, 2)).size).toBe(0)
})

function post(
  id: string,
  type: 'user' | 'agent',
  sender: string,
  fields: Partial<AgentMessageMetadata> = {},
): AgentPersistedMessage {
  return {
    id,
    role: 'user',
    parts: [{ type: 'text', text: id }],
    metadata: {
      version: 1,
      sender: { type, id: sender, displayName: sender },
      source: type === 'agent' ? 'agent.thread' : 'nuphos',
      sentAt: '2026-01-01T14:00:00Z',
      ...fields,
    },
  }
}

test('shows the linked Agent response and qualifies what a partial history can confirm', () => {
  const original = post('sale', 'user', 'me', { groupRequestAgentIds: ['a', 'b', 'a'] })
  const hiddenQuote = post('total', 'agent', 'a', { groupResponseTo: original.id })
  const followUp = post('another sale', 'user', 'me')
  const differentRequest = post('total two', 'agent', 'a', { groupResponseTo: followUp.id })
  const referenceOnly = post('other', 'agent', 'c', { groupResponseTo: original.id })
  const unrelated = post('logistics update', 'agent', 'b')
  const lateReply = post('shipping', 'agent', 'b', { groupResponseTo: original.id })
  const forgedLink = post('not an Agent reply', 'user', 'b', { groupResponseTo: original.id })
  const posts = [
    original,
    hiddenQuote,
    followUp,
    differentRequest,
    referenceOnly,
    unrelated,
    forgedLink,
  ]
  const partial = groupReplyStatuses(posts, agents)

  expect(partial.get(original.id)).toEqual([
    { agentId: 'a', name: 'Finance', responseId: hiddenQuote.id },
    { agentId: 'b', name: 'Logistics' },
  ])
  const rendered = renderToStaticMarkup(
    <GroupReplies recipients={partial.get(original.id)!} mine />,
  )

  expect(rendered).toContain('Replied to this message')
  expect(rendered).toContain('No linked reply in loaded messages')
  expect(rendered).not.toContain('Operations')
  expect(partial.has(followUp.id)).toBe(false)

  const afterReconnect = groupReplyStatuses([...posts, lateReply], agents)

  expect(afterReconnect.get(original.id)?.map((status) => status.responseId)).toEqual([
    hiddenQuote.id,
    lateReply.id,
  ])
  expect(groupReplyStatuses([lateReply], agents).size).toBe(0)
  expect(
    groupReplyStatuses([...posts, lateReply], [agents[0]!, agents[2]!]).get(original.id),
  ).toEqual([{ agentId: 'a', name: 'Finance', responseId: hiddenQuote.id }])
})

test('legacy quotes and presence carry no proof that a loaded request got a linked reply', () => {
  const request = post('first', 'user', 'me', { groupRequestAgentIds: ['a', 'b'] })
  const quote = post('legacy reply', 'agent', 'b', {
    replyTo: { id: 'first', authorName: 'Me', text: 'first' },
  })

  expect(
    groupReplyStatuses([request, quote], agents)
      .get(request.id)
      ?.map((status) => status.responseId),
  ).toEqual([undefined, undefined])
  expect(groupReplyStatuses([post('old', 'user', 'me'), quote], agents).size).toBe(0)
})
