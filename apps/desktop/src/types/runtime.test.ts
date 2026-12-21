// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { decodeRuntimeLogin } from '../../shared/mexerica/runtime-login.ts'

import type { RuntimeLoginStatus } from './runtime.ts'

test('runtime login decodes optional Pi model state without invalidating old or malformed responses', () => {
  const status: RuntimeLoginStatus = {
    attemptId: 'attempt-1',
    state: 'connected',
    expiresAt: '2030-01-01T00:00:00Z',
  }
  const modelState = { savedModel: 'gemini-fixture', availability: 'unavailable' } as const

  assert.deepEqual(decodeRuntimeLogin(status), status)
  assert.deepEqual(decodeRuntimeLogin({ ...status, modelState }), { ...status, modelState })
  assert.deepEqual(decodeRuntimeLogin({ ...status, modelState, state: 'starting' }), {
    ...status,
    state: 'starting',
  })

  for (const bad of [
    null,
    [],
    { ...modelState, availability: 'future' },
    { ...modelState, savedModel: 'bad id' },
  ]) {
    const received = JSON.parse(
      JSON.stringify({ ...status, modelState: bad }),
    ) as RuntimeLoginStatus

    assert.deepEqual(decodeRuntimeLogin(received), status)
  }
})
