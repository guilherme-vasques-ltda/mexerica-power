// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { serializeConversationDoc } from './conversation-doc'

test('an ordinary question hidden by a queued answer still counts as open for drafts', () => {
  const request = { question: 'Which date?', askedAt: '2026-12-30T12:00:00Z', status: 'open' }
  const row = serializeConversationDoc(
    {
      inputRequests: [
        { ...request, id: 'queued', category: 'preference' },
        { ...request, id: 'closed', category: 'preference', status: 'answered' },
        { ...request, id: 'secret', category: 'credential' },
      ],
    },
    new Set(['queued']),
  )

  expect(row.openAnswerRequestIds).toEqual(['queued'])
  expect(row.inputRequests).toMatchObject([{ id: 'secret' }])
})
