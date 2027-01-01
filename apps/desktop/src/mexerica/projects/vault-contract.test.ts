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
    { before: false, opened: false, items: [{ id: P, name: 'LOJA', on: true }] },
  )
})
