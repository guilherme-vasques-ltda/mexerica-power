import assert from 'node:assert/strict'
import { test } from 'node:test'

import { towerQuestion } from './tower-question.ts'

import type { AgentConversation, AgentInputRequest } from '../../api/agent-types'
import type { InboxQuestion } from '../../views/inbox/inboxItems'

const item = { sessionId: 'task', questionId: 'question', owned: true }
const fixedTime = Date.parse('2026-12-28T12:00:00Z')
const request = (changes: Partial<AgentInputRequest> = {}): AgentInputRequest => ({
  id: 'question',
  category: 'preference',
  question: 'Which headline?',
  options: ['Welcome', 'Summer sale'],
  status: 'open',
  askedAt: '2026-12-28T11:00:00Z',
  revision: 0,
  ...changes,
})

function row(question = request(), changes: Partial<AgentConversation> = {}): InboxQuestion {
  return {
    conversation: {
      sessionId: 'task',
      teamId: 'team',
      isOwner: true,
      title: 'Campaign',
      inputRequests: [question],
      ...changes,
    } as AgentConversation,
    request: question,
  }
}
const match = (...rows: InboxQuestion[]) => towerQuestion('team', item, rows, fixedTime)

test('uses the exact conversation, request and wording revision', () => {
  assert.deepEqual(match(row(request({ revision: 2 }))), {
    teamId: 'team',
    sessionId: 'task',
    id: 'question',
    revision: 2,
    title: 'Campaign',
    question: 'Which headline?',
    body: undefined,
    options: ['Welcome', 'Summer sale'],
  })
  assert.equal(match(row(request({ id: 'other' }))), undefined)
  assert.equal(match(row(request(), { sessionId: 'different' })), undefined)
  assert.equal(match(row(request(), { teamId: 'other' })), undefined)
  assert.equal(match(row(request(), { isOwner: false })), undefined)
  assert.equal(match(row(request(), { readOnly: true })), undefined)
})

test('leaves multiple, answered and deferred questions in their existing surfaces', () => {
  assert.equal(match(row(), row(request({ id: 'other' }))), undefined)
  assert.equal(
    match(row(request(), { inputRequests: [request(), request({ id: 'other' })] })),
    undefined,
  )
  assert.equal(match(row(request({ status: 'answered' }))), undefined)
  assert.equal(match(row(request({ snoozedUntil: '2026-12-29T00:00:00Z' }))), undefined)
  assert.equal(match(row(request({ revision: undefined }))), undefined)
})

test('keeps grants, secrets, attachments, forms and multiple choices out of the shortcut', () => {
  for (const changes of [
    { category: 'approval' },
    { category: 'tool-approval' },
    { category: 'risk_tradeoff' },
    { category: 'credential' },
    { category: 'integration' },
    { mexericaSettings: { proposalId: 'plan' } },
    { secretName: 'secret' },
    { files: ['report'] },
    { multiSelect: true },
    { questions: [{ question: 'Another question' }] },
    { options: [''] },
    { options: ['Yes', 'Yes'] },
  ])
    assert.equal(match(row(request(changes))), undefined)
})
