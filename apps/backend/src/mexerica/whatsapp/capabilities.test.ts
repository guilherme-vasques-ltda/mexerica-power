import { describe, expect, test } from 'bun:test'

import { whatsappCapabilities } from './capabilities'
import { SAVING_MS, storedView } from './stored-media'

import type { MexericaWhatsappSettings } from '@/config/mexerica-whatsapp'

const on: MexericaWhatsappSettings = {
  enabled: true,
  bridgeUrl: 'unix:/run/x.sock',
  bridgeToken: 'x'.repeat(40),
  sessionKey: 'k'.repeat(64),
  sessionKeyPrevious: undefined,
}

describe('host mode (MEP-397)', () => {
  test('ready with no bridge token or session key, and announces host only then', () => {
    const host: MexericaWhatsappSettings = {
      enabled: true,
      bridgeUrl: '',
      bridgeToken: undefined,
      sessionKey: undefined,
      sessionKeyPrevious: undefined,
      host: true,
    }

    expect(whatsappCapabilities(host)?.host).toBe(true)
    expect(whatsappCapabilities(on)).not.toHaveProperty('host')
    expect(whatsappCapabilities({ ...host, enabled: false })).toBeUndefined()
  })
})

describe('saved WhatsApp media in the offer', () => {
  test('announced only with the bot storage on; the rest of the inbox stays as it was', () => {
    const before = whatsappCapabilities(on)!.inbox
    const stored = whatsappCapabilities(on, { stored: true })!.inbox

    expect(before).not.toHaveProperty('stored')
    expect(whatsappCapabilities(on, { stored: false })!.inbox).toEqual(before)
    expect(stored).toEqual({ ...before, stored: true })
    expect(whatsappCapabilities({ ...on, enabled: false }, { stored: true })).toBeUndefined()
  })

  test('a save that never ended reads as not saved; only a saved file shows its details', () => {
    const now = new Date('2026-12-06T12:00:00Z')
    const since = (ms: number) => new Date(now.getTime() - ms)

    expect(storedView({ state: 'saving', since: since(1000) }, now)).toEqual({ state: 'saving' })
    expect(storedView({ state: 'saving', since: since(SAVING_MS + 1) }, now)).toEqual({
      state: 'not_saved',
    })
    expect(storedView({ state: 'saving' }, now)).toEqual({ state: 'not_saved' })
    expect(
      storedView({ state: 'saved', fileId: 'f', name: 'a.ogg', size: 5, contentType: 'audio/ogg' }),
    ).toEqual({ state: 'saved', fileId: 'f', name: 'a.ogg', size: 5, contentType: 'audio/ogg' })
    expect(storedView({ state: 'removed', fileId: 'f', name: 'a.ogg' })).toEqual({
      state: 'removed',
    })
  })
})
