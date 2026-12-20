import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'

import { queryClient } from '../../lib/query/client'

import { PREWARM_COOLDOWN_MS, prewarmDictation, resetDictationPrewarm } from './dictationPrewarm'
import { voiceKey } from './use-voice'

beforeEach(() => {
  resetDictationPrewarm()
  queryClient.clear()
})

test('prewarmDictation warms account and voice query caches with cooldown and never calls getUserMedia', async () => {
  let accountCalls = 0
  let capabilitiesCalls = 0
  let keysCalls = 0
  let getUserMediaCalls = 0

  const previousWindow = (globalThis as { window?: unknown }).window
  const previousNavigator = (globalThis as { navigator?: unknown }).navigator

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      api: {
        mexericaDictationAccount: async () => {
          accountCalls += 1

          return { account: 'u1@server', safe: true }
        },
        mexericaVoiceCapabilities: async () => {
          capabilitiesCalls += 1

          return { stt: ['whisper'], tts: [], keys: [], liveCall: false }
        },
        mexericaVoiceKeys: async () => {
          keysCalls += 1

          return []
        },
      },
    },
  })
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: async () => {
          getUserMediaCalls += 1
          throw new Error('must never be called during prewarm')
        },
      },
    },
  })

  try {
    prewarmDictation('u1', 1_000)
    await Promise.resolve()
    await Promise.resolve()

    assert.equal(accountCalls, 1)
    assert.equal(capabilitiesCalls, 1)
    assert.equal(keysCalls, 1)
    assert.equal(getUserMediaCalls, 0)
    assert.ok(queryClient.getQueryData([...voiceKey('u1'), 'capabilities']))
    assert.deepEqual(queryClient.getQueryData([...voiceKey('u1'), 'keys']), [])

    // Inside cooldown window: idempotent no-op.
    prewarmDictation('u1', 1_000 + PREWARM_COOLDOWN_MS - 1)
    await Promise.resolve()
    assert.equal(accountCalls, 1)
    assert.equal(capabilitiesCalls, 1)
    assert.equal(keysCalls, 1)
    assert.equal(getUserMediaCalls, 0)

    // After cooldown window expires: runs again (account re-warmed; query cache still fresh).
    prewarmDictation('u1', 1_000 + PREWARM_COOLDOWN_MS + 1)
    await Promise.resolve()
    assert.equal(accountCalls, 2)
    assert.equal(getUserMediaCalls, 0)
  } finally {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: previousWindow })
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: previousNavigator,
    })
  }
})
