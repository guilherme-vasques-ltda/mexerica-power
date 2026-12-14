// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseArea } from './area-contract.ts'
import { projectRequest } from './contract.ts'

const P = '11111111-1111-1111-1111-111111111111'
const G = '22222222-2222-2222-2222-222222222222'
const C = '33333333-3333-3333-3333-333333333333'
const base = '/teams/team/mexerica-projects'

test('area operations become fixed routes; names and refs are checked before they leave', () => {
  assert.deepEqual(projectRequest('team', { kind: 'area', projectId: P }), {
    method: 'GET',
    path: `${base}/${P}/area`,
  })
  assert.deepEqual(
    projectRequest('team', { kind: 'createGroup', projectId: P, name: '  Front  ' }),
    {
      method: 'POST',
      path: `${base}/${P}/area/groups`,
      body: { name: 'Front' },
    },
  )
  assert.deepEqual(
    projectRequest('team', { kind: 'renameGroup', projectId: P, groupId: G, name: 'X' }),
    { method: 'PATCH', path: `${base}/${P}/area/groups/${G}`, body: { name: 'X' } },
  )
  assert.deepEqual(projectRequest('team', { kind: 'deleteGroup', projectId: P, groupId: G }), {
    method: 'DELETE',
    path: `${base}/${P}/area/groups/${G}`,
  })
  assert.deepEqual(
    projectRequest('team', {
      kind: 'placeTask',
      projectId: P,
      ref: `capy:${C}:thread_1`,
      groupId: null,
    }),
    {
      method: 'PUT',
      path: `${base}/${P}/area/placements`,
      body: { ref: `capy:${C}:thread_1`, groupId: null },
    },
  )
  for (const bad of [
    { kind: 'area', projectId: '../x' },
    { kind: 'createGroup', projectId: P, name: '   ' },
    { kind: 'createGroup', projectId: P, name: 'x'.repeat(81) },
    { kind: 'renameGroup', projectId: P, groupId: 'nope', name: 'X' },
    { kind: 'placeTask', projectId: P, ref: 'other:1', groupId: G },
    { kind: 'placeTask', projectId: P, ref: 'task:a/b', groupId: G },
    { kind: 'placeTask', projectId: P, ref: 'task:a', groupId: '../g' },
  ])
    assert.throws(() => projectRequest('team', bad as never))
})

test('the area answer keeps only valid groups and placements of known groups', () => {
  assert.deepEqual(
    parseArea({
      groups: [
        { id: G, name: 'Front', order: 2 },
        { id: 'bad', name: 'x' },
        { id: P, name: '', order: 1 },
      ],
      placements: [
        { ref: 'task:a', groupId: G },
        { ref: 'task:b', groupId: P },
        { ref: 'nope', groupId: G },
      ],
    }),
    { groups: [{ id: G, name: 'Front', order: 2 }], placements: [{ ref: 'task:a', groupId: G }] },
  )
  assert.deepEqual(parseArea(null), { groups: [], placements: [] })
})
