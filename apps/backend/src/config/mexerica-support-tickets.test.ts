import { describe, expect, test } from 'bun:test'

import {
  isOfficialServer,
  supportChatAvailable,
  supportTicketsAvailable,
} from './mexerica-support-tickets'

import type { MexericaSupportTicketsSettings } from './mexerica-support-tickets'

const official: MexericaSupportTicketsSettings = {
  enabled: true,
  chatEnabled: true,
  retentionMonths: 12,
  moderationEnabled: true,
  publicUrl: 'https://api.mexerica.app',
  linear: { apiKey: 'key', teamId: 'team' },
}

describe('support tickets availability', () => {
  test('the official server with its destination takes reports', () => {
    expect(supportTicketsAvailable(official)).toBe(true)
    expect(supportTicketsAvailable({ ...official, publicUrl: 'https://api.mexerica.app/' })).toBe(
      true,
    )
  })

  test('a self-hosted server never takes reports, even with a destination of its own', () => {
    for (const publicUrl of [
      undefined,
      'https://mexerica.example.com',
      'https://api.mexerica.app.example.com',
      'http://api.mexerica.app',
      'https://api.mexerica.app:8443',
      'not a url',
    ])
      expect(supportTicketsAvailable({ ...official, publicUrl })).toBe(false)
  })

  test('the switch and the destination still gate the official server', () => {
    expect(supportTicketsAvailable({ ...official, enabled: false })).toBe(false)
    expect(supportTicketsAvailable({ ...official, linear: { apiKey: 'key' } as never })).toBe(false)
    expect(supportTicketsAvailable({ ...official, linear: { teamId: 'team' } as never })).toBe(
      false,
    )
  })

  test('only the official address counts as the official server', () => {
    expect(isOfficialServer('https://api.mexerica.app')).toBe(true)
    expect(isOfficialServer('https://web.mexerica.app')).toBe(false)
  })
})

describe('support chat availability', () => {
  const open = { enabled: true, listenHost: 'entry', entry: {} }

  test('the chat can stay off while existing Bot reports remain available', () => {
    const settings = { ...official, chatEnabled: false }

    expect(supportChatAvailable(settings, open)).toBe(false)
    expect(supportTicketsAvailable(settings)).toBe(true)
  })

  test('only on the official server, and only while the team has where to answer', () => {
    expect(supportChatAvailable(official, open)).toBe(true)
    expect(supportChatAvailable({ ...official, enabled: false }, open)).toBe(false)
    expect(supportChatAvailable({ ...official, publicUrl: 'https://own.example' }, open)).toBe(
      false,
    )
    for (const closed of [{ enabled: false }, { listenHost: undefined }, { entry: null }])
      expect(supportChatAvailable(official, { ...open, ...closed })).toBe(false)
  })
})
