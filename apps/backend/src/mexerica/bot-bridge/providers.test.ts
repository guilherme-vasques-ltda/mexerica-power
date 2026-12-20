import { expect, test } from 'bun:test'

import {
  bridgeCapabilities,
  bridgeProviderIds,
  externalBotProviders,
  linkProvider,
} from './providers'
import { mcpSlotKeys } from './rate-limit'

test('each provider declares how it wakes; only bell and poll go through the bridge; api providers are announced apart', () => {
  expect(bridgeProviderIds).toEqual(['grok', 'muse', 'dots'])
  expect(externalBotProviders.grok.wake).toBe('bell')
  expect(externalBotProviders.muse.wake).toBe('poll')
  expect(externalBotProviders.capy.wake).toBe('api')
  expect(externalBotProviders.devin.wake).toBe('api')
  expect(bridgeCapabilities()).toEqual({
    providers: [
      { id: 'grok', wake: 'bell' },
      { id: 'muse', wake: 'poll' },
      { id: 'dots', wake: 'poll' },
    ],
    quota: 'connection',
    privateAddress: ['muse', 'dots'],
    schedule: true,
    delivery: 1,
    agents: ['capy', 'devin'],
  })
})

test('links stored before providers existed are Grok links', () => {
  expect(linkProvider({})).toBe('grok')
  expect(linkProvider({ provider: 'muse' })).toBe('muse')
})

test('each credential gets its own lane and every lane shares one ceiling', () => {
  const [first, all] = mcpSlotKeys('a'.repeat(43))
  const [second, sameAll] = mcpSlotKeys('b'.repeat(43))

  expect(first).not.toBe(second)
  expect(all).toBe(sameAll)
  expect(first).not.toContain('a'.repeat(43))
  expect(mcpSlotKeys()[0]).toEndWith(':anonymous')
  expect(mcpSlotKeys('a'.repeat(43))[0]).toBe(first)
})

test('a provider switched off is neither offered nor given a private address', () => {
  expect(bridgeCapabilities(['dots'])).toMatchObject({
    providers: [
      { id: 'grok', wake: 'bell' },
      { id: 'muse', wake: 'poll' },
    ],
    privateAddress: ['muse'],
  })
})

test('with the private address switched off, no provider gets one and Dots is not offered', () => {
  expect(bridgeCapabilities([], false)).toMatchObject({
    providers: [
      { id: 'grok', wake: 'bell' },
      { id: 'muse', wake: 'poll' },
    ],
    privateAddress: [],
  })
})
