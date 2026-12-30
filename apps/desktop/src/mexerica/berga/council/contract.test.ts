import assert from 'node:assert/strict'
import { test } from 'node:test'

import { councilRequest } from '../../../../shared/mexerica/council-request.ts'
import {
  councilsInChat,
  emptyCouncilDraft,
  normalizeCouncilDraft,
  selectedCouncilQuestion,
  validCouncilDraft,
} from './model.ts'

import type { CouncilAction, CouncilRequest } from '../../../../shared/mexerica/council.ts'

const root = '/teams/test/berga'

test('the Council bridge constructs fixed routes and preserves the approved revision', () => {
  assert.deepEqual(
    councilRequest(root, { action: 'offer', sessionId: 'session:1', questionId: 'question-1' }),
    {
      method: 'GET',
      path: `${root}/council/offer?sessionId=session%3A1&questionId=question-1`,
    },
  )
  assert.deepEqual(councilRequest(root, { action: 'finish', id: 'card-1', version: 2 }), {
    method: 'POST',
    path: `${root}/council/card-1/finish`,
    body: { version: 2 },
  })
  const draft = emptyCouncilDraft('chat', 'en')

  assert.deepEqual(councilRequest(root, { action: 'start', draft, previewToken: 'snapshot' }), {
    method: 'POST',
    path: `${root}/council`,
    body: { ...draft, previewToken: 'snapshot' },
  })
  assert.throws(() => councilRequest(root, { action: 'get', id: '../other' }))
  assert.throws(() => councilRequest(root, { action: 'stop', id: 'card', version: -1 }))
  assert.throws(() => councilRequest(root, { action: 'unknown' } as unknown as CouncilAction))
})

test('draft creation leaves the originating conversation private and requires alternatives', () => {
  const draft = {
    ...emptyCouncilDraft('session', 'en'),
    question: ' Choice ',
    options: [' First', 'Second ', ''],
  }

  assert.equal(validCouncilDraft(draft), true)
  assert.deepEqual(normalizeCouncilDraft(draft).options, ['First', 'Second'])
  assert.equal(draft.originSessionId, 'session')
  assert.equal(validCouncilDraft({ ...draft, options: ['First', 'First'] }), false)
  assert.equal(validCouncilDraft({ ...draft, options: ['First'] }), false)
  assert.notEqual(emptyCouncilDraft('session', 'en').decisionId, draft.decisionId)
})

test('a Tower invite only looks up a live, revisioned decision and keeps the chosen row', () => {
  const decision = { id: 'decision', category: 'risk_tradeoff', status: 'open', revision: 1 }
  const ownerApproval = { id: 'approval', category: 'credential', status: 'open', revision: 4 }

  assert.deepEqual(selectedCouncilQuestion([decision, ownerApproval], 'decision'), decision)
  assert.equal(selectedCouncilQuestion([decision, ownerApproval], 'approval'), undefined)
  assert.equal(selectedCouncilQuestion([{ ...decision, status: 'answered' }]), undefined)
  assert.deepEqual(selectedCouncilQuestion([{ ...decision, revision: undefined }]), {
    ...decision,
    revision: 0,
  })
  assert.equal(selectedCouncilQuestion([decision], 'old-decision'), undefined)
})

test('the chat keeps open rounds, a due review and only the latest recent answer', () => {
  const now = Date.parse('2026-12-29T12:00:00.000Z')
  const at = (id: string, status: string, hours: number, reviewDue = false) =>
    ({
      id,
      status,
      reviewDue,
      statusSince: new Date(now - hours * 3_600_000).toISOString(),
    }) as CouncilRequest
  const shown = (requests: CouncilRequest[]) => councilsInChat(requests, now).map(({ id }) => id)

  assert.deepEqual(
    shown([
      at('open', 'running', 0),
      at('due', 'completed', 500, true),
      at('latest', 'completed', 2),
      at('earlier', 'completed', 3),
      at('old', 'expired', 300),
    ]),
    ['open', 'due', 'latest'],
  )
  assert.deepEqual(shown([at('old', 'completed', 25)]), [])
})
