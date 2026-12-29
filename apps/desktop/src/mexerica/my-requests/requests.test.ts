// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { matchRequest, ownRequests } from './requests.ts'

import type { Message } from '../../components/agent/panel/model.ts'

function message(id: string, overrides: Partial<Message> = {}): Message {
  return { id, role: 'user', parts: [{ type: 'text', text: 'Revisão da proposta' }], ...overrides }
}

test('keeps only visible requests by the person, including attachment-only requests', () => {
  const meta = {
    version: 1 as const,
    sender: { type: 'user' as const, id: 'person', displayName: 'Person' },
    sentAt: '2026-01-01T00:00:00Z',
    source: 'nuphos' as const,
  }
  const rows = ownRequests(
    [
      message('text'),
      message('approval', { turnKind: 'plan-approval' }),
      message('empty', { parts: [] }),
      message('agent', { role: 'assistant' }),
      message('teammate', { metadata: { ...meta, sender: { ...meta.sender, id: 'other' } } }),
      message('answered', { metadata: { ...meta, requestId: 'card' } }),
      message('file', { parts: [{ type: 'local-file', path: '/sample.pdf' }], metadata: meta }),
    ],
    'person',
    false,
  )

  assert.deepEqual(rows, [
    { id: 'text', number: 1, text: 'Revisão da proposta' },
    { id: 'file', number: 2, text: '' },
  ])
  assert.equal(matchRequest(rows[0], ' REVISAO ', 'Attachment'), true)
  assert.equal(matchRequest(rows[1], 'attach', 'Attachment'), true)
  assert.deepEqual(ownRequests([message('unattributed')], 'person', true), [])
})
