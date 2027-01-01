import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseProjectCapabilities } from '../../projects/capabilities.ts'

import { deliverablesRequest, isDeliverablesOperation } from './contract.ts'

const projectId = '00000000-0000-4000-8000-000000000001'
const deliverableId = '10000000-0000-4000-8000-000000000001'
const correctionId = '50000000-0000-4000-8000-000000000001'
const place = { projectId, deliverableId }
const project = `/teams/loja/mexerica-project-deliverables/${projectId}`
const all = `${project}/${deliverableId}/corrections`

test('each correction operation has its own checked route', () => {
  const confirm = {
    kind: 'confirmCorrection',
    ...place,
    correctionId,
    revision: 2,
    expectedSequence: 1,
  } as const

  assert.ok(isDeliverablesOperation(confirm))
  assert.deepEqual(deliverablesRequest('loja', confirm), {
    method: 'POST',
    path: `${all}/${correctionId}/confirm`,
    body: { revision: 2, expectedSequence: 1 },
  })
  assert.deepEqual(deliverablesRequest('loja', { kind: 'openCorrections', projectId }), {
    method: 'GET',
    path: `${project}/corrections`,
  })
  assert.deepEqual(
    deliverablesRequest('loja', {
      kind: 'reportCorrection',
      ...place,
      id: correctionId,
      text: ' O prazo está errado. ',
    }),
    { method: 'POST', path: all, body: { id: correctionId, text: 'O prazo está errado.' } },
  )
  assert.throws(() =>
    deliverablesRequest('loja', {
      kind: 'reportCorrection',
      ...place,
      id: correctionId,
      text: ' ',
    }),
  )
  assert.throws(() => deliverablesRequest('loja', { ...confirm, revision: 0 }))
  assert.throws(() => deliverablesRequest('loja', { ...confirm, correctionId: '../x' }))
})

test('an older server has no corrections', () => {
  const on = { deliverables: 1, deliverableCorrections: 1 }

  assert.equal(parseProjectCapabilities({ deliverables: 1 }).deliverableCorrections, undefined)
  assert.equal(parseProjectCapabilities(on).deliverableCorrections, true)
  assert.equal(
    parseProjectCapabilities({ ...on, deliverables: 0 }).deliverableCorrections,
    undefined,
  )
})
