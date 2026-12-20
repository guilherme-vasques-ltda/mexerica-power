import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { botChatRow } from '../../components/sidebar/bot-status'
import { chatSidebarItem } from '../../components/sidebar/chat-item'

import type { AgentConversation } from '../../api'

const conversation: AgentConversation = {
  sessionId: 'conv-a',
  title: 'Conversation',
  firstMessage: '',
  messageCount: 0,
  createdAt: '2026-11-12T00:00:00Z',
  lastActiveAt: '2026-11-12T00:00:00Z',
}

const failedRun = { state: 'idle' as const, schemaVersion: 2 as const, phase: 'failed' }

test('a conversation row carries indisputable failure and ignores a run the person stopped', () => {
  const row = chatSidebarItem({
    conversation,
    teamId: 'team-a',
    active: false,
    runtimeState: failedRun,
    unread: false,
  })

  assert.equal(row.failed, true)
  const healthy = chatSidebarItem({
    conversation,
    teamId: 'team-a',
    active: false,
    runtimeState: { state: 'idle', schemaVersion: 2 },
    unread: false,
  })

  assert.equal(healthy.failed, false)
  const stopped = chatSidebarItem({
    conversation,
    teamId: 'team-a',
    active: false,
    runtimeState: { state: 'idle', schemaVersion: 2, phase: 'stopped' },
    unread: false,
  })

  assert.equal(stopped.failed, false)
  const resumed = chatSidebarItem({
    conversation,
    teamId: 'team-a',
    active: false,
    runtimeState: { state: 'idle', schemaVersion: 2, phase: 'resume_failed' },
    unread: false,
  })

  assert.equal(resumed.failed, true)
})

test('a Bot row carries the failure its activity already reports and ignores a stopped run', () => {
  const chat = chatSidebarItem({
    conversation,
    teamId: 'team-a',
    active: false,
    runtimeState: undefined,
    unread: false,
  })
  const failedRow = botChatRow({
    chat: { ...chat, channel: true },
    bot: { conversation, runtimeState: failedRun },
    kids: [],
    faces: [],
    unread: false,
  })

  assert.equal(failedRow.failed, true)
  const idleRow = botChatRow({
    chat: { ...chat, channel: true },
    bot: { conversation, runtimeState: { state: 'idle', schemaVersion: 2 } },
    kids: [],
    faces: [],
    unread: false,
  })

  assert.equal(idleRow.failed, false)
  const stoppedRow = botChatRow({
    chat: { ...chat, channel: true },
    bot: { conversation, runtimeState: { state: 'idle', schemaVersion: 2, phase: 'stopped' } },
    kids: [],
    faces: [],
    unread: false,
  })

  assert.equal(stoppedRow.failed, false)
})
