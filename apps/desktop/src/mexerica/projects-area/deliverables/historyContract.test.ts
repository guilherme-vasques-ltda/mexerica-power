import assert from 'node:assert/strict'
import { test } from 'node:test'

import { deliverablesRequest, isDeliverablesOperation } from './contract.ts'
import { parseTrashed, parseVersion } from './history.ts'

import type { DeliverablesOperation } from './contract.ts'

const projectId = '00000000-0000-4000-8000-000000000001'
const deliverableId = '10000000-0000-4000-8000-000000000001'
const base = '/teams/team-a/mexerica-project-deliverables'
const at = '2026-12-19T18:00:00.000Z'

test('the history and trash operations become the routes the server mounts', () => {
  const cases: [DeliverablesOperation, unknown][] = [
    [
      { kind: 'deliverableVersions', projectId, deliverableId },
      { method: 'GET', path: `${base}/${projectId}/${deliverableId}/versions` },
    ],
    [
      { kind: 'deliverableVersion', projectId, deliverableId, revision: 2 },
      { method: 'GET', path: `${base}/${projectId}/${deliverableId}/versions/2` },
    ],
    [
      {
        kind: 'restoreDeliverableVersion',
        projectId,
        deliverableId,
        revision: 2,
        expectedRevision: 5,
      },
      {
        method: 'POST',
        path: `${base}/${projectId}/${deliverableId}/versions/2/restore`,
        body: { expectedRevision: 5 },
      },
    ],
    [
      { kind: 'deliverableTrash', projectId },
      { method: 'GET', path: `${base}/${projectId}/trash` },
    ],
    [
      { kind: 'restoreTrashedDeliverable', projectId, deliverableId },
      { method: 'POST', path: `${base}/${projectId}/trash/${deliverableId}/restore` },
    ],
    [
      { kind: 'purgeTrashedDeliverable', projectId, deliverableId },
      { method: 'DELETE', path: `${base}/${projectId}/trash/${deliverableId}` },
    ],
  ]

  for (const [op, request] of cases) {
    assert.equal(isDeliverablesOperation(op), true)
    assert.deepEqual(deliverablesRequest('team-a', op), request)
  }
})

test('a bad id or revision never leaves the app', () => {
  const bad: unknown[] = [
    { kind: 'deliverableVersions', projectId: '../x', deliverableId },
    { kind: 'deliverableVersion', projectId, deliverableId, revision: 0 },
    { kind: 'deliverableVersion', projectId, deliverableId, revision: 1.5 },
    { kind: 'restoreDeliverableVersion', projectId, deliverableId, revision: 1 },
    { kind: 'purgeTrashedDeliverable', projectId, deliverableId: 'trash' },
  ]

  for (const op of bad)
    assert.throws(() => deliverablesRequest('team-a', op as DeliverablesOperation))
})

test('versions and trashed items that do not fit are dropped, and unknown fields go', () => {
  const version = {
    revision: 2,
    kind: 'plan',
    title: 'Plano',
    folder: '',
    status: 'todo',
    author: { by: 'bot', userId: 'u', botId: 's', sessionId: 's', extra: 1 },
    createdAt: at,
    content: 'texto',
    secret: 'x',
  }

  assert.deepEqual(parseVersion(version), {
    revision: 2,
    kind: 'plan',
    title: 'Plano',
    folder: '',
    status: 'todo',
    author: { by: 'bot', userId: 'u', botId: 's', sessionId: 's' },
    createdAt: at,
    content: 'texto',
  })
  assert.equal(parseVersion({ ...version, revision: 0 }), null)
  assert.equal(parseVersion({ ...version, author: { by: 'robot', userId: 'u' } }), null)

  const summary = {
    id: deliverableId,
    projectId,
    folder: '',
    kind: 'plan',
    title: 'Plano',
    status: 'todo',
    link: null,
    source: { by: 'person', userId: 'u' },
    revision: 1,
    createdAt: at,
    updatedAt: at,
    canManage: true,
  }
  const trashed = { ...summary, deletedAt: at, deletedBy: 'u', purgeAfter: at }

  assert.deepEqual(parseTrashed(trashed), trashed)
  assert.equal(parseTrashed(summary), null)
})
