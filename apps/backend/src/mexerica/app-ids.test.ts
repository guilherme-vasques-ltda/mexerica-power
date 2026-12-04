import { afterEach, describe, expect, test } from 'bun:test'

import { messagingConfig } from '@/config/messaging'

const saved = process.env.APNS_BUNDLE_ID

afterEach(() => {
  if (saved === undefined) delete process.env.APNS_BUNDLE_ID
  else process.env.APNS_BUNDLE_ID = saved
})

describe('APNs topic', () => {
  test('defaults to the Mexerica iOS app', () => {
    delete process.env.APNS_BUNDLE_ID
    expect(messagingConfig().apns.bundleId).toBe('computer.mexerica.appios')
  })
  test('a server configured with another bundle id keeps it', () => {
    process.env.APNS_BUNDLE_ID = 'ai.nuphos.ios'
    expect(messagingConfig().apns.bundleId).toBe('ai.nuphos.ios')
  })
})
