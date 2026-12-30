import assert from 'node:assert/strict'
import test from 'node:test'

import { parsePendingQuestionIndicator } from '../../../shared/mexerica/question-indicator.ts'

import { pendingQuestionIndicator } from './model.ts'

import type { AgentConversation, AgentInputRequest } from '../../api/agent-types.ts'

const owner = 'user@https://workspace.example'
const team = 'team'
const now = Date.parse('2026-12-30T00:00:00.000Z')

function conversation(
  sessionId: string,
  id: string,
  over?: Partial<AgentInputRequest>,
  chat?: Partial<AgentConversation>,
): AgentConversation {
  return {
    sessionId,
    isOwner: true,
    title: 'Private conversation title',
    inputRequests: [
      {
        id,
        askedAt: `2026-12-29T00:00:0${id}.000Z`,
        question: 'Private question text',
        status: 'open',
        ...over,
      },
    ],
    ...chat,
  } as AgentConversation
}

test('the menu bar counts only open, unsnoozed questions of this person', () => {
  const rows = [
    conversation('old', '1'),
    conversation('newest', '2'),
    conversation('answered-here', '3'),
    conversation('other-owner', '4', undefined, { isOwner: false }),
    conversation('snoozed', '5', { snoozedUntil: '2026-12-31T00:00:00Z' }),
    conversation('answered-elsewhere', '6', { status: 'answered' }),
    conversation('waiting-for-work', '7', undefined, { inputRequests: [] }),
  ]

  assert.deepEqual(pendingQuestionIndicator(rows, new Map([['3', Infinity]]), owner, team, now), {
    count: 2,
    owner,
    teamId: team,
    sessionId: 'newest',
    questionId: '2',
  })
})

test('the count goes away when a newer listing has no unanswered question', () => {
  const rows = [conversation('one', '1', { status: 'answered' })]

  assert.equal(pendingQuestionIndicator(rows, new Map(), owner, team, now), null)
  assert.equal(pendingQuestionIndicator([], new Map(), owner, team, now), null)
})

test('the main process ignores malformed targets and carries no private text', () => {
  const payload = {
    count: 2,
    owner,
    teamId: team,
    sessionId: 'session',
    questionId: 'question',
  }

  assert.deepEqual(parsePendingQuestionIndicator({ ...payload, title: 'secret' }), payload)
  assert.equal(parsePendingQuestionIndicator({ ...payload, questionId: '../secret' }), null)
  assert.equal(parsePendingQuestionIndicator({ ...payload, count: -1 }), null)
})
