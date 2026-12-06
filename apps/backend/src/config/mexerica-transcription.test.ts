import { afterEach, describe, expect, test } from 'bun:test'

import { mexericaTranscriptionConfig } from './mexerica-transcription'

const keys = [
  'MEXERICA_TRANSCRIPTION',
  'MEXERICA_TRANSCRIPTION_MANAGED_KEY',
  'MEXERICA_TRANSCRIPTION_FREE_MINUTES',
  'MEXERICA_TRANSCRIPTION_OVERAGE_USD_PER_HOUR',
  'MEXERICA_TRANSCRIPTION_MAX_FILE_MINUTES',
  'MEXERICA_TRANSCRIPTION_MAX_FILE_MB',
  'MEXERICA_TRANSCRIPTION_ALERT_HOURS',
  'MEXERICA_TRANSCRIPTION_API_URL',
  'MEXERICA_TRANSCRIPTION_UPLOAD_HOSTS',
  'MEXERICA_TRANSCRIPTION_LEDGER_TOKEN',
  'MEXERICA_TRANSLATION',
  'MEXERICA_TRANSLATION_FREE_CHARS',
  'MEXERICA_TRANSLATION_OVERAGE_USD_PER_MCHARS',
  'MEXERICA_TRANSLATION_MAX_CHARS',
  'NODE_ENV',
]
const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]))

afterEach(() => {
  for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
})

const clear = () => {
  for (const key of keys) delete process.env[key]
}

describe('mexericaTranscriptionConfig', () => {
  test('off, with no managed service, no free minutes and no price by default', () => {
    clear()

    expect(mexericaTranscriptionConfig()).toEqual({
      enabled: false,
      managedKey: undefined,
      freeMinutes: 0,
      overageUsdPerHour: null,
      maxFileMinutes: 60,
      maxFileBytes: 100 * 1024 * 1024,
      alertMinutes: null,
      apiUrl: 'https://api.mamutecloud.com',
      uploadHosts: [],
    })
  })

  test('the managed key and its price count only while the area is on', () => {
    clear()
    process.env.MEXERICA_TRANSCRIPTION_MANAGED_KEY = 'key'
    process.env.MEXERICA_TRANSCRIPTION_OVERAGE_USD_PER_HOUR = '1.5'

    expect(mexericaTranscriptionConfig()).toMatchObject({
      managedKey: undefined,
      overageUsdPerHour: null,
    })

    process.env.MEXERICA_TRANSCRIPTION = 'true'

    expect(mexericaTranscriptionConfig()).toMatchObject({
      managedKey: 'key',
      overageUsdPerHour: 1.5,
    })
  })

  test('the ledger token counts only beside the managed key, and only a long one', () => {
    clear()
    process.env.MEXERICA_TRANSCRIPTION = 'true'
    process.env.MEXERICA_TRANSCRIPTION_LEDGER_TOKEN = 'x'.repeat(40)

    expect(mexericaTranscriptionConfig().ledgerToken).toBeUndefined()
    process.env.MEXERICA_TRANSCRIPTION_MANAGED_KEY = 'key'
    expect(mexericaTranscriptionConfig().ledgerToken).toBe('x'.repeat(40))
    process.env.MEXERICA_TRANSCRIPTION_LEDGER_TOKEN = 'short'
    expect(() => mexericaTranscriptionConfig()).toThrow(
      'MEXERICA_TRANSCRIPTION_LEDGER_TOKEN must be 32 to 512 characters',
    )
  })

  test('a price without the managed key is never offered', () => {
    clear()
    process.env.MEXERICA_TRANSCRIPTION = 'true'
    process.env.MEXERICA_TRANSCRIPTION_OVERAGE_USD_PER_HOUR = '1.5'

    expect(mexericaTranscriptionConfig().overageUsdPerHour).toBeNull()
  })

  test('the operator sets the free minutes, the limits, the alert and the API', () => {
    clear()
    process.env.MEXERICA_TRANSCRIPTION = 'true'
    process.env.MEXERICA_TRANSCRIPTION_FREE_MINUTES = '30'
    process.env.MEXERICA_TRANSCRIPTION_MAX_FILE_MINUTES = '10'
    process.env.MEXERICA_TRANSCRIPTION_MAX_FILE_MB = '16'
    process.env.MEXERICA_TRANSCRIPTION_ALERT_HOURS = '5'
    process.env.MEXERICA_TRANSCRIPTION_API_URL = 'http://127.0.0.1:9/'
    process.env.NODE_ENV = 'test'

    expect(mexericaTranscriptionConfig()).toMatchObject({
      freeMinutes: 30,
      maxFileMinutes: 10,
      maxFileBytes: 16 * 1024 * 1024,
      alertMinutes: 300,
      apiUrl: 'http://127.0.0.1:9',
    })
  })

  test('outside tests the server always talks to the provider over TLS, whatever the override says', () => {
    for (const env of ['production', 'development', undefined]) {
      clear()
      if (env) process.env.NODE_ENV = env
      process.env.MEXERICA_TRANSCRIPTION_API_URL = 'http://127.0.0.1:9'

      expect(mexericaTranscriptionConfig().apiUrl).toBe('https://api.mamutecloud.com')
    }
  })

  test('a malformed value fails at boot naming the setting, never echoing what was typed', () => {
    const pasted = 'mamute-secret-pasted-in-the-wrong-field'

    for (const key of [
      'MEXERICA_TRANSCRIPTION_OVERAGE_USD_PER_HOUR',
      'MEXERICA_TRANSCRIPTION_FREE_MINUTES',
      'MEXERICA_TRANSCRIPTION_ALERT_HOURS',
      'MEXERICA_TRANSCRIPTION_MAX_FILE_MINUTES',
      'MEXERICA_TRANSCRIPTION_MAX_FILE_MB',
      'MEXERICA_TRANSCRIPTION_UPLOAD_HOSTS',
    ]) {
      clear()
      process.env.MEXERICA_TRANSCRIPTION = 'true'
      process.env.MEXERICA_TRANSCRIPTION_MANAGED_KEY = 'key'
      process.env[key] = pasted
      let message = ''

      try {
        mexericaTranscriptionConfig()
      } catch (error) {
        message = (error as Error).message
      }
      expect(message).toContain(key)
      expect(message).not.toContain(pasted)
    }
  })

  test('upload hosts are exact names, lower-cased, without wildcard, port or scheme', () => {
    clear()
    process.env.MEXERICA_TRANSCRIPTION_UPLOAD_HOSTS =
      ' Uploads.Example.test , cdn.example.test,uploads.example.test'
    expect(mexericaTranscriptionConfig().uploadHosts).toEqual([
      'uploads.example.test',
      'cdn.example.test',
    ])
    for (const bad of ['*.example.test', 'example.test:443', 'https://example.test', 'localhost']) {
      process.env.MEXERICA_TRANSCRIPTION_UPLOAD_HOSTS = bad
      expect(() => mexericaTranscriptionConfig()).toThrow('MEXERICA_TRANSCRIPTION_UPLOAD_HOSTS')
    }
  })

  test('translation exists only beside transcription, with no number of its own by default', () => {
    clear()
    process.env.MEXERICA_TRANSLATION = 'true'
    expect(mexericaTranscriptionConfig().translation).toBeUndefined()

    process.env.MEXERICA_TRANSCRIPTION = 'true'
    expect(mexericaTranscriptionConfig().translation).toEqual({
      freeChars: 0,
      overageUsdPerMChars: null,
      maxChars: 500_000,
    })

    process.env.MEXERICA_TRANSLATION_FREE_CHARS = '2000'
    process.env.MEXERICA_TRANSLATION_OVERAGE_USD_PER_MCHARS = '2'
    process.env.MEXERICA_TRANSLATION_MAX_CHARS = '1000'
    // The price counts only beside the operator's key, as for the minutes.
    expect(mexericaTranscriptionConfig().translation?.overageUsdPerMChars).toBeNull()
    process.env.MEXERICA_TRANSCRIPTION_MANAGED_KEY = 'key'
    expect(mexericaTranscriptionConfig().translation).toEqual({
      freeChars: 2000,
      overageUsdPerMChars: 2,
      maxChars: 1000,
    })
    process.env.MEXERICA_TRANSLATION_MAX_CHARS = '0'
    expect(() => mexericaTranscriptionConfig()).toThrow('MEXERICA_TRANSLATION_MAX_CHARS')
    process.env.MEXERICA_TRANSLATION = 'false'
    expect(mexericaTranscriptionConfig().translation).toBeUndefined()
  })
})
