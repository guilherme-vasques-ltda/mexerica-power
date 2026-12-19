import { describe, expect, test } from 'bun:test'

import {
  DEFAULT_TRANSCRIPTION_PREFERENCE,
  offeredProviders,
  preferenceBody,
  providerFor,
  readPreference,
} from './preferences'

describe('the transcription choice', () => {
  test('nothing saved reads as today: Mamute, with every source on', () => {
    expect(readPreference(null)).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE)
    expect(DEFAULT_TRANSCRIPTION_PREFERENCE).toEqual({
      provider: 'mamute',
      sources: { whatsapp: true, files: true, meetings: true },
    })
    for (const source of ['whatsapp', 'files', 'meetings'] as const) {
      expect(providerFor(readPreference(undefined), source, ['mamute', 'deepgram'])).toEqual({
        ok: true,
        provider: 'mamute',
      })
    }
  })

  test('each source turns off on its own', () => {
    for (const source of ['whatsapp', 'files', 'meetings'] as const) {
      const preference = readPreference({ sources: { [source]: false } })

      expect(providerFor(preference, source, ['mamute'])).toEqual({
        ok: false,
        code: 'transcription_source_off',
      })
      for (const other of ['whatsapp', 'files', 'meetings'] as const) {
        if (other !== source) expect(providerFor(preference, other, ['mamute']).ok).toBe(true)
      }
    }
  })

  test('a provider outside the list is refused, never swapped for another', () => {
    expect(providerFor(readPreference({ provider: 'deepgram' }), 'files', ['mamute'])).toEqual({
      ok: false,
      code: 'transcription_provider_unavailable',
    })
    expect(
      providerFor(readPreference({ provider: 'acme' }), 'files', ['mamute', 'deepgram']),
    ).toEqual({ ok: false, code: 'transcription_provider_unavailable' })
    expect(providerFor(readPreference({ provider: 'deepgram' }), 'whatsapp')).toEqual({
      ok: true,
      provider: 'deepgram',
    })
  })

  test('broken saved values read as their defaults', () => {
    expect(readPreference({ provider: 7, sources: { whatsapp: 'no', files: null } })).toEqual(
      DEFAULT_TRANSCRIPTION_PREFERENCE,
    )
  })

  test('the operator list keeps a fixed order and ignores unknown names', () => {
    expect(offeredProviders(['deepgram', 'acme', 'mamute'])).toEqual(['mamute', 'deepgram'])
    expect(offeredProviders(['none'])).toEqual([])
  })

  test('only known providers and sources may be saved', () => {
    expect(preferenceBody.safeParse({ provider: 'deepgram' }).success).toBe(true)
    expect(preferenceBody.safeParse({ provider: 'acme' }).success).toBe(false)
    expect(preferenceBody.safeParse({ sources: { email: true } }).success).toBe(false)
    expect(preferenceBody.safeParse({ sources: { meetings: false } }).success).toBe(true)
  })
})
