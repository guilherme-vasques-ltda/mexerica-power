import assert from 'node:assert/strict'
import { test } from 'node:test'

import { homeRequest } from './contract.ts'

const section = { id: 'a1', name: 'Loja', collapsed: false, sessionIds: ['x'] }

test('the routes are the ones the server mounts, per team', () => {
  assert.deepEqual(homeRequest('team1', { kind: 'capabilities' }), {
    method: 'GET',
    path: '/teams/team1/mexerica-home/capabilities',
  })
  assert.deepEqual(homeRequest('team1', { kind: 'sections' }), {
    method: 'GET',
    path: '/teams/team1/mexerica-home/sections',
  })
  assert.deepEqual(
    homeRequest('team1', { kind: 'saveSections', expectedRevision: 3, sections: [section] }),
    {
      method: 'PUT',
      path: '/teams/team1/mexerica-home/sections',
      body: { expectedRevision: 3, sections: [section] },
    },
  )
})

test('nothing but what the contract allows crosses to a route', () => {
  const save = (sections: unknown, expectedRevision: unknown = 0) =>
    homeRequest('t', { kind: 'saveSections', expectedRevision, sections } as never)

  assert.throws(() => homeRequest('../x', { kind: 'sections' }))
  assert.throws(() => homeRequest('t', { kind: 'other' } as never))
  assert.throws(() => homeRequest('t', null as never))
  assert.throws(() => save([section], -1))
  assert.throws(() => save([section], 1.5))
  assert.throws(() => save([{ ...section, id: 'a/b' }]))
  assert.throws(() => save([{ ...section, name: '' }]))
  assert.throws(() => save([{ ...section, name: 'x'.repeat(41) }]))
  assert.throws(() => save([{ ...section, sessionIds: ['x'.repeat(65)] }]))
  assert.throws(() =>
    save(Array.from({ length: 51 }, (_, i) => ({ ...section, id: `s${String(i)}` }))),
  )
  assert.throws(() => save('no'))
})
