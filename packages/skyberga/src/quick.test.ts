// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { isErrorCode as isErrorCodeV14 } from './v1.4.ts'
import {
  QUICK_ERRORS,
  QUICK_LIMITS,
  VOICE_ERRORS,
  VOICE_LIMITS,
  isErrorCodeV15,
  isQuickErrorCode,
  isVoiceErrorCode,
  quickErrorForModel,
  voiceErrorForModel,
} from './v1.5.ts'

describe('quick and voice error vocabularies (v1.5)', () => {
  test('v1.5 accepts all 10 quick_* error codes while v1.4 remains closed', () => {
    expect(QUICK_ERRORS.length).toBe(10)
    for (const code of QUICK_ERRORS) {
      expect(isQuickErrorCode(code)).toBe(true)
      expect(isErrorCodeV15(code)).toBe(true)
      expect(isErrorCodeV14(code)).toBe(false)
      const message = quickErrorForModel(code)

      expect(typeof message).toBe('string')
      expect(message.length).toBeGreaterThan(10)
    }
    expect(isQuickErrorCode('quick_bogus')).toBe(false)
    expect(QUICK_LIMITS.ocrMaxLabels).toBe(200)
    expect(QUICK_LIMITS.maxFindQueryChars).toBe(200)
  })

  test('v1.5 accepts all 3 voice_* error codes while v1.4 remains closed', () => {
    expect(VOICE_ERRORS.length).toBe(3)
    for (const code of VOICE_ERRORS) {
      expect(isVoiceErrorCode(code)).toBe(true)
      expect(isErrorCodeV15(code)).toBe(true)
      expect(isErrorCodeV14(code)).toBe(false)
      const message = voiceErrorForModel(code)

      expect(typeof message).toBe('string')
      expect(message.length).toBeGreaterThan(10)
    }
    expect(isVoiceErrorCode('voice_bogus')).toBe(false)
    expect(VOICE_LIMITS.maxBufferMs).toBe(15_000)
    expect(VOICE_LIMITS.defaultPauseMs).toBe(400)
  })
})
