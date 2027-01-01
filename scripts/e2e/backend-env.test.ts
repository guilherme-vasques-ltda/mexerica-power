// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { backendEnv } from './backend-env.ts'

test('the test backend uses the configured loopback binding', () => {
  const env = backendEnv(4000, 'http://localhost:4000', 'mongodb://localhost:27017')

  assert.equal(env.MEXERICA_LISTEN_HOST, '127.0.0.1')
})
