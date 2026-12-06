import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isVoiceKeyOwnerRequest } from './contract.ts'
import { parseSavedKey, parseSavedKeys } from './saved-keys.ts'
import {
  durationText,
  quotaExceededText,
  transcriptionErrorText,
  translationExceededText,
  translationUsageText,
  usageText,
} from './transcription-text.ts'
import {
  parseTranscriptionCapabilities,
  parseTranscriptionUsage,
  TRANSCRIPTION_PROVIDERS,
  transcriptionFromResponse,
} from './transcription.ts'

const API = 'https://mexerica.example'

/** The whole answer of a server with transcription on, as it is sent today. */
const FULL = {
  transcription: {
    version: 1,
    media: ['audio', 'video'],
    contacts: ['marked', 'all'],
    defaults: { audio: false, video: false, contacts: 'marked' },
    personalKey: true,
    managed: true,
    overage: true,
  },
}

test('the full offer of a newer server is read', () => {
  assert.deepEqual(transcriptionFromResponse(200, JSON.stringify(FULL), API), {
    version: 1,
    personalKey: true,
    managed: true,
    overage: true,
  })
})

test('an older server, or one with transcription off, shows nothing', () => {
  assert.equal(transcriptionFromResponse(404, '', API), null)
  assert.equal(transcriptionFromResponse(403, '', API), null)
  assert.equal(transcriptionFromResponse(200, '{}', API), null)
  assert.equal(transcriptionFromResponse(200, '<html>proxy</html>', API), null)
  assert.throws(() => transcriptionFromResponse(503, '', API))
})

test('an offer with neither a personal key nor managed minutes shows nothing', () => {
  const { personalKey: _p, managed: _m, overage: _o, ...rest } = FULL.transcription

  assert.equal(parseTranscriptionCapabilities({ transcription: rest }, API), null)
})

test('a version this app does not know shows nothing', () => {
  const next = { transcription: { ...FULL.transcription, version: 2 } }

  assert.equal(parseTranscriptionCapabilities(next, API), null)
})

test('only what is offered is shown, and buying more only with the managed service', () => {
  assert.deepEqual(
    parseTranscriptionCapabilities({ transcription: { version: 1, personalKey: true } }, API),
    { version: 1, personalKey: true, managed: false, overage: false },
  )
  assert.deepEqual(
    parseTranscriptionCapabilities({ transcription: { version: 1, managed: true } }, API),
    { version: 1, personalKey: false, managed: true, overage: false },
  )
  assert.equal(
    parseTranscriptionCapabilities({ transcription: { version: 1, overage: true } }, API),
    null,
  )
})

test('a key is never offered over plain HTTP', () => {
  assert.equal(
    parseTranscriptionCapabilities(
      { transcription: { version: 1, personalKey: true } },
      'http://box.example',
    ),
    null,
  )
  assert.deepEqual(parseTranscriptionCapabilities(FULL, 'http://box.example'), {
    version: 1,
    personalKey: false,
    managed: true,
    overage: true,
  })
})

test('the saved transcription key is read like a voice key', () => {
  const key = { provider: 'mamute', last4: 'a1b2', status: 'ok', checkedAt: '2026-12-01T00:00:00Z' }

  assert.deepEqual(parseSavedKeys({ keys: [key] }, TRANSCRIPTION_PROVIDERS), [key])
  assert.deepEqual(parseSavedKeys({ keys: [] }, TRANSCRIPTION_PROVIDERS), [])
  assert.deepEqual(parseSavedKey({ key: { ...key, status: 'invalid' } }, TRANSCRIPTION_PROVIDERS), {
    ...key,
    status: 'invalid',
  })
  assert.throws(() => parseSavedKeys({}, TRANSCRIPTION_PROVIDERS))
  assert.throws(() =>
    parseSavedKey({ key: { ...key, last4: 'whole-key' } }, TRANSCRIPTION_PROVIDERS),
  )
})

test('seeing, removing and the month minutes need no AI sharing notice; saving and testing do', () => {
  assert.equal(isVoiceKeyOwnerRequest('GET', '/agent/mexerica-transcription/keys'), true)
  assert.equal(isVoiceKeyOwnerRequest('GET', '/agent/mexerica-transcription/usage'), true)
  assert.equal(isVoiceKeyOwnerRequest('DELETE', '/agent/mexerica-transcription/keys/mamute'), true)
  assert.equal(isVoiceKeyOwnerRequest('PUT', '/agent/mexerica-transcription/keys/mamute'), false)
  assert.equal(
    isVoiceKeyOwnerRequest('POST', '/agent/mexerica-transcription/keys/mamute/test'),
    false,
  )
})

const usage = {
  month: '2026-12',
  usedMinutes: 80,
  reservedMinutes: 0,
  limitMinutes: 120,
}

test('the month minutes are read, and a server without the managed service shows none', () => {
  assert.deepEqual(parseTranscriptionUsage({ usage }), { ...usage, exceeded: false })
  assert.deepEqual(
    parseTranscriptionUsage({ usage: { ...usage, code: 'transcription_quota_exceeded' } }),
    { ...usage, exceeded: true },
  )
  assert.equal(parseTranscriptionUsage({}), null)
  assert.equal(parseTranscriptionUsage({ usage: { ...usage, usedMinutes: -1 } }), null)
})

test('the month translation characters are read only when the server sends them', () => {
  const translation = { month: '2026-12', usedChars: 1200, reservedChars: 300, limitChars: 50000 }
  const read = parseTranscriptionUsage({ usage, translation })

  assert.deepEqual(read, {
    ...usage,
    exceeded: false,
    translation: { ...translation, exceeded: false },
  })
  assert.equal(translationUsageText(read!.translation!), 'Translation: 1,500 of 50,000 characters')
  assert.equal(
    translationUsageText(read!.translation!, 'pt-BR'),
    'Translation: 1.500 of 50.000 characters',
  )
  assert.equal(translationExceededText(read!.translation!), null)
  const full = parseTranscriptionUsage({
    usage,
    translation: { ...translation, code: 'translation_quota_exceeded' },
  })!.translation!

  assert.equal(translationExceededText(full), "You used this month's translation characters.")
  assert.deepEqual(parseTranscriptionUsage({ usage }), { ...usage, exceeded: false })
  assert.deepEqual(
    parseTranscriptionUsage({ usage, translation: { ...translation, usedChars: -1 } }),
    {
      ...usage,
      exceeded: false,
    },
  )
})

test('the month minutes read as hours and minutes', () => {
  assert.equal(durationText(80), '1 h 20 min')
  assert.equal(durationText(120), '2 h')
  assert.equal(durationText(45), '45 min')
  assert.equal(usageText({ ...usage, exceeded: false }), '1 h 20 min of 2 h used this month')
})

test('the allowance notice is the app text, suggesting only what the server offers', () => {
  const full = { ...usage, usedMinutes: 120, exceeded: true }
  const text = (personalKey: boolean, overage: boolean) =>
    quotaExceededText(full, { personalKey, overage })

  assert.equal(
    quotaExceededText({ ...usage, exceeded: false }, { personalKey: true, overage: true }),
    null,
  )
  assert.equal(
    text(true, true),
    'You used the 2 h of free transcription this month. Use your own key or buy more.',
  )
  assert.equal(
    text(true, false),
    'You used the 2 h of free transcription this month. Use your own key.',
  )
  assert.equal(
    text(false, true),
    'You used the 2 h of free transcription this month. Buy more to keep going.',
  )
  assert.equal(text(false, false), 'You used the 2 h of free transcription this month.')
})

test('each error code has words of its own, and an unknown one has none', () => {
  assert.equal(
    transcriptionErrorText('transcription_key_invalid'),
    'The provider did not accept this key.',
  )
  assert.equal(transcriptionErrorText('transcription_whatever'), undefined)
})
