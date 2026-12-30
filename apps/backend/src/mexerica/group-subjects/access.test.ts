import { expect, test } from 'bun:test'

import { groupSubjectAccess } from './access'

import type { AgentConversation } from '@/lib/agent/db/shared'

const now = new Date()
const group: AgentConversation = {
  sessionId: 'group',
  userId: 'owner',
  teamId: 'team',
  kind: 'channel',
  group: true,
  title: 'Plan',
  generalAccess: 'reply',
  participantIds: ['member'],
  guestAgentIds: ['guest-agent'],
  guestSpans: [{ agentSessionId: 'guest-agent', from: now }],
  firstMessage: '',
  messageCount: 0,
  createdAt: now,
  lastActiveAt: now,
}

test('a subject follows current group membership rather than guests or broad workspace access', () => {
  expect(groupSubjectAccess(group, 'owner')).toEqual({ canWrite: true })
  expect(groupSubjectAccess(group, 'member')).toEqual({ canWrite: true })
  expect(groupSubjectAccess(group, 'guest-agent')).toBeNull()
  expect(groupSubjectAccess(group, 'teammate')).toBeNull()
  expect(groupSubjectAccess({ ...group, participantIds: [] }, 'member')).toBeNull()
  expect(groupSubjectAccess({ ...group, archivedAt: now }, 'member')).toEqual({ canWrite: false })
})

test('only native group conversations can have subjects', () => {
  expect(groupSubjectAccess(null, 'owner')).toBeNull()
  expect(groupSubjectAccess({ ...group, group: undefined }, 'owner')).toBeNull()
  expect(groupSubjectAccess({ ...group, kind: undefined }, 'owner')).toBeNull()
  expect(groupSubjectAccess({ ...group, external: 'slack' }, 'owner')).toBeNull()
  expect(groupSubjectAccess({ ...group, externalBotDirectLink: 'external' }, 'owner')).toBeNull()
  expect(groupSubjectAccess({ ...group, externalBotPrivateRoom: true }, 'owner')).toBeNull()
})
