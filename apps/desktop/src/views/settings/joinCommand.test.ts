// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { joinCommand } from './joinCommand.ts'

test('the command to run on the machine names the API it joins', () => {
  const join = { token: 'tok', expiresAt: '', apiUrl: 'https://api.mexerica.app' }

  assert.equal(
    joinCommand(join),
    'curl -fsSL https://nuphos.ai/install | sh -s -- --join tok --api-url https://api.mexerica.app',
  )
  assert.equal(
    joinCommand({ ...join, apiUrl: null }),
    'curl -fsSL https://nuphos.ai/install | sh -s -- --join tok',
  )
  assert.match(joinCommand({ ...join, apiUrl: 'https://api.dev' }), / --api-url https:\/\/api.dev$/)
})
