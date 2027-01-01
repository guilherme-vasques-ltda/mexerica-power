import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseProjectVault, vaultRequest } from '../../../shared/mexerica/project-vault.ts'

const P = '11111111-1111-1111-1111-111111111111'

test('only ids reach the server, on the path of one project', () => {
  assert.deepEqual(vaultRequest('t1', { kind: 'chooseVault', projectId: P, items: [P] }), {
    method: 'PUT',
    path: `/teams/t1/mexerica-projects/${P}/vault`,
    body: { items: [P] },
  })
  assert.throws(() => vaultRequest('t1', { kind: 'projectVault', projectId: '../x' }))
  assert.throws(() => vaultRequest('t1', { kind: 'chooseVault', projectId: P, items: ['LOJA'] }))
})

test('nothing but the name, the id and the switch is kept of what the server sent', () => {
  assert.deepEqual(
    parseProjectVault({
      before: false,
      items: [{ id: P, name: 'LOJA', on: true, ciphertext: 'x' }, { name: 'sem id' }],
    }),
    {
      before: false,
      opened: false,
      items: [{ id: P, name: 'LOJA', on: true, added: false }],
      sharing: null,
    },
  )
})

test('a key is placed by id, with the audience the page showed', () => {
  const version = 'a'.repeat(64)
  const op = { kind: 'placeVaultKey', projectId: P, item: P, to: 'shared', on: true } as const

  assert.deepEqual(vaultRequest('t1', { ...op, audience: version }), {
    method: 'POST',
    path: `/teams/t1/mexerica-projects/${P}/vault/keys`,
    body: { item: P, to: 'shared', on: true, audience: version },
  })
  assert.throws(() => vaultRequest('t1', { ...op, item: 'LOJA' }))
  assert.throws(() => vaultRequest('t1', { ...op, to: 'all' as never }))
  assert.throws(() => vaultRequest('t1', { ...op, audience: 'x' }))
})

test('what is shared keeps only names, and its audience', () => {
  const { sharing } = parseProjectVault({
    items: [],
    audience: { team: false, version: 'v', people: ['Ana', 3] },
    shared: [{ id: P, name: 'LOJA', on: true, mine: true, waiting: ['Carla'], ciphertext: 'x' }],
    closing: 1,
  })

  assert.deepEqual(sharing, {
    audience: { team: false, version: 'v', people: ['Ana'] },
    items: [{ id: P, name: 'LOJA', on: true, mine: true, ownerName: '', waiting: ['Carla'] }],
    closing: 1,
  })
})
