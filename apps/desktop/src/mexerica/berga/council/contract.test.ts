import assert from 'node:assert/strict'
import { test } from 'node:test'

import { councilRequest } from '../../../../shared/mexerica/council-request.ts'
import {
  emptyCouncilDraft,
  normalizeCouncilDraft,
  selectedCouncilQuestion,
  validCouncilDraft,
} from './model.ts'

import type { CouncilAction } from '../../../../shared/mexerica/council.ts'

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
