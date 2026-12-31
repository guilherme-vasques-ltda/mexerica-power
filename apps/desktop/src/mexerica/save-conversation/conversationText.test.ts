import assert from 'node:assert/strict'
import { test } from 'node:test'

import { conversationText } from './conversationText.ts'

import type { AgentConversationDetail, AgentPersistedMessage } from '../../api/agent-types'

const NOW = Date.parse('2026-12-31T15:00:00Z')
const detail = (over: Partial<AgentConversationDetail> = {}) =>
  ({
    sessionId: 's',
    title: 'Launch',
    owner: { id: 'u1', name: 'Ana' },
    messages: [],
    ...over,
  }) as unknown as AgentConversationDetail
const message = (over: Partial<AgentPersistedMessage>): AgentPersistedMessage => ({
  id: 'm',
  role: 'user',
  parts: [],
  createdAt: '2026-12-31T14:02:00Z',
  ...over,
})
const from = (type: 'user' | 'agent' | 'system', id: string, displayName: string, source: string) =>
  ({
    version: 1,
    source,
    sentAt: '2026-12-31T14:05:00Z',
    sender: { type, id, displayName },
  }) as AgentPersistedMessage['metadata']
const text = (value: string) => [{ type: 'text', text: value }]

test('a task says who wrote, when, the words and the names of the files', () => {
  const out = conversationText(
    detail(),
    [
      message({
        id: 'a',
        parts: [
          ...text('Review this'),
          { type: 'local-file', path: '/Users/ana/Private/plan.pdf' },
          { type: 'image', url: 'data:x', mediaType: 'image/png', fileName: 'shot.png' },
        ],
      }),
      message({ id: 'b', role: 'assistant', parts: text('Done') }),
    ],
    new Map([['b', ['report.csv']]]),
    NOW,
  )

  assert.match(out, /^Launch\nSaved from Mexerica on .*2026/)
  assert.match(out, /Ana · .*2026.*\nReview this\nAttachments: plan\.pdf, shot\.png/)
  assert.match(out, /Agent · .*2026.*\nDone\nAttachments: report\.csv/)
  assert.ok(!out.includes('/Users/ana'))
})

test('steps, thinking, hidden context and notices written for the Agent stay out', () => {
  const out = conversationText(
    detail(),
    [
      message({
        parts: [
          ...text('Hello'),
          { type: 'data-model-context', data: { text: 'SECRET context' } },
          { type: 'cloud-setup-handoff', instruction: 'SECRET handoff' },
        ],
      }),
      message({
        role: 'assistant',
        parts: [
          { type: 'reasoning', text: 'SECRET thinking' },
          { type: 'tool', toolName: 'bash', toolCallId: 't', output: 'SECRET output' },
          ...text('Hi'),
        ],
      }),
      message({
        parts: text('SECRET start instructions'),
        metadata: from('system', 'nuphos:bot-onboarding', 'Mexerica', 'agent.resource'),
      }),
      message({ parts: text('SECRET approval'), turnKind: 'plan-approval' }),
    ],
    new Map(),
    NOW,
  )

  assert.ok(!out.includes('SECRET'), out)
  assert.match(out, /Hello/)
  assert.match(out, /Hi/)
})

test('an answered question shows who answered what, not the notice', () => {
  const notice = [
    'Your question was answered (requestId r1).',
    'Answered by: "Ana"',
    'Question: Which color?',
    'Answer:',
    '- Which color? → Orange',
    'Continue the work.',
  ].join('\n')
  const out = conversationText(
    detail(),
    [
      message({
        parts: text(notice),
        metadata: from('system', 'nuphos:decision', 'Mexerica', 'agent.resource'),
      }),
    ],
    new Map(),
    NOW,
  )

  assert.match(out, /Ana · .*\nWhich color\?\n→ Orange/)
  assert.ok(!out.includes('requestId'))
})

test('a chat names each person and Agent and leaves out any other sender', () => {
  const out = conversationText(
    detail({ kind: 'channel' }),
    [
      message({ parts: text('Morning'), metadata: from('user', 'u2', 'Bia', 'nuphos') }),
      message({ parts: text('Ready'), metadata: from('agent', 'b1', 'Mex', 'agent.thread') }),
      message({ parts: text('SECRET wake'), metadata: from('system', 'x', 'X', 'agent.resource') }),
      message({ parts: text('SECRET unsigned') }),
    ],
    new Map(),
    NOW,
  )

  assert.match(out, /Bia · .*\nMorning/)
  assert.match(out, /Mex · .*\nReady/)
  assert.ok(!out.includes('SECRET'))
})
