import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseProjectCapabilities } from '../../projects/capabilities.ts'

import { deliverablesRequest, isDeliverablesOperation } from './contract.ts'
import { readDeliverableCard } from './deliverableCard.ts'

const projectId = '00000000-0000-4000-8000-000000000001'
const deliverableId = '10000000-0000-4000-8000-000000000001'
const base = '/teams/loja/mexerica-project-deliverables'

test('each shortcut operation has its own checked route', () => {
  const add = { kind: 'addDeliverableShortcut', projectId, deliverableId } as const

  assert.ok(isDeliverablesOperation(add))
  assert.deepEqual(deliverablesRequest('loja', add), {
    method: 'PUT',
    path: `${base}/${projectId}/${deliverableId}/shortcut`,
  })
  assert.deepEqual(deliverablesRequest('loja', { kind: 'deliverableShortcuts' }), {
    method: 'GET',
    path: `${base}/shortcuts`,
  })
  assert.deepEqual(
    deliverablesRequest('loja', { kind: 'removeDeliverableShortcut', shortcutId: deliverableId }),
    { method: 'DELETE', path: `${base}/shortcuts/${deliverableId}` },
  )
  assert.throws(() =>
    deliverablesRequest('loja', { kind: 'removeDeliverableShortcut', shortcutId: '../x' }),
  )
})

test('an older server has no shortcuts', () => {
  assert.equal(parseProjectCapabilities({ deliverables: 1 }).deliverableShortcuts, undefined)
  assert.equal(
    parseProjectCapabilities({ deliverables: 1, deliverableShortcuts: 1 }).deliverableShortcuts,
    true,
  )
  assert.equal(
    parseProjectCapabilities({ deliverableShortcuts: 1 }).deliverableShortcuts,
    undefined,
  )
})

test('only what the Mexerica tool saved becomes a card, with ids alone', () => {
  const output = {
    content: [
      {
        type: 'text',
        text: JSON.stringify({ item: { id: deliverableId, projectId, title: 'Frete' } }),
      },
    ],
  }
  const part = { state: 'output-available', input: { action: 'create' }, output }
  const toolName = 'mcp__nuphos-tools__project_deliverables'

  assert.deepEqual(readDeliverableCard({ ...part, toolName }), { projectId, deliverableId })
  assert.equal(readDeliverableCard({ ...part, toolName, input: { action: 'read' } }), null)
  assert.equal(readDeliverableCard({ ...part, toolName, state: 'output-error' }), null)
  assert.equal(
    readDeliverableCard({ ...part, toolName: 'mcp__other__project_deliverables' }),
    null,
  )
  assert.equal(readDeliverableCard({ ...part, toolName, output: 'Not allowed' }), null)
})
