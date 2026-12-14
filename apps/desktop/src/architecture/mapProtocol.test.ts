import assert from 'node:assert/strict'
import { test } from 'node:test'

import { mapPatch, mapSaveRequest, mapWriteMode, readMapUpdate } from './mapProtocol.ts'

import type { Diagram, MapPatch } from './schema.ts'

const legacy: Diagram = {
  id: 'map',
  teamId: 'team',
  name: 'Orders',
  updatedAt: '2026-01-02T00:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
  nodes: [],
  views: [{ id: 'main', name: 'Flow', edges: [] }],
}

test('the Desktop can poll a previous server using GET and cannot build a write', async () => {
  const calls: string[] = []
  const remote = { ...legacy, name: 'Updated by another editor', updatedAt: legacy.createdAt }
  const updated = await readMapUpdate(legacy, {
    archGetDiagram: async () => {
      calls.push('GET map')

      return remote
    },
    archStamp: async () => {
      calls.push('GET stamp')
      throw new Error('previous server has no stamp route')
    },
  })

  assert.equal(updated, remote)
  assert.deepEqual(calls, ['GET map'])
  assert.equal(mapWriteMode(legacy), 'read-only')
  assert.equal(mapPatch(legacy, { ...legacy, name: 'Local draft' }), null)
})

test('map ops beat the conditional PUT and use the revision of the loaded map', () => {
  const base = { ...legacy, capabilities: { mapOps: true, conditionalPut: true } }
  const patch = mapPatch(base, { ...base, updatedAt: 'local', name: 'Draft' })

  assert.ok(patch)
  assert.deepEqual(mapSaveRequest('team', 'map', patch), [
    'POST',
    '/teams/team/architecture-diagrams/map/ops',
    { updatedAt: legacy.updatedAt, ops: [{ type: 'rename', name: 'Draft' }] },
  ])
})

test('a legacy payload at the IPC boundary cannot become an unconditional PUT', () => {
  const legacyPayload = { name: 'Unversioned map' } as MapPatch

  assert.throws(() => mapSaveRequest('team', 'map', legacyPayload), /revision/i)
})

test('a server explicitly advertising conditional PUT receives a revision-checked snapshot', () => {
  const base = { ...legacy, capabilities: { mapOps: false, conditionalPut: true } }
  const patch = mapPatch(base, { ...base, updatedAt: 'local', name: 'Draft' })

  assert.ok(patch)
  assert.deepEqual(mapSaveRequest('team', 'map', patch), [
    'PUT',
    '/teams/team/architecture-diagrams/map',
    { updatedAt: legacy.updatedAt, name: 'Draft', nodes: legacy.nodes, views: legacy.views },
  ])
})

test('if a server rolls back, a missing stamp only falls back to reading the map', async () => {
  const base = { ...legacy, capabilities: { mapOps: true, conditionalPut: true } }
  const updated = await readMapUpdate(base, {
    archGetDiagram: async () => legacy,
    archStamp: async () => {
      throw new Error('__ATLAS_API_ERROR__{"code":"route_not_found","message":"Missing route"}')
    },
  })

  assert.equal(updated, legacy)
  assert.equal(mapWriteMode(legacy), 'read-only')
})
