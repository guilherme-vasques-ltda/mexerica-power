// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { saveRefusal } from './save-error.ts'

const atlas = (body: object) =>
  new Error(
    `Error invoking remote method 'mexerica:plugins': Error: __ATLAS_API_ERROR__${JSON.stringify(body)}`,
  )

test('a save the server refused shows its reason and code', () => {
  const message =
    'O serviço não encontrou este projeto com este token. Confira o ID ou o código do projeto.'

  assert.deepEqual(saveRefusal(atlas({ code: 'plugin_target_not_found', message })), {
    code: 'plugin_target_not_found',
    message,
  })
})

test('a save that never reached the server has no reason to show', () => {
  assert.equal(saveRefusal(new TypeError('fetch failed')), undefined)
  assert.equal(saveRefusal(atlas({ message: 'HTTP 502' })), undefined)
})
