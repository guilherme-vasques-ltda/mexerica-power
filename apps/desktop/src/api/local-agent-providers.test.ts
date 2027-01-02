import assert from 'node:assert/strict'
import { test } from 'node:test'

import { WINDOWS_UNSUPPORTED_LOCAL_AGENT_PROVIDERS } from './local-agent-providers.ts'

test('Windows leaves out the same four', () => {
  assert.deepEqual(WINDOWS_UNSUPPORTED_LOCAL_AGENT_PROVIDERS, [
    'cursor',
    'codebuddy',
    'minimax',
    'custom',
  ])
})
