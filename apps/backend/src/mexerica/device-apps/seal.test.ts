import { createPrivateKey, createPublicKey } from 'node:crypto'

import { describe, expect, test } from 'bun:test'

import { sealFor } from './seal'
import { sealedOnIphone } from './seal-double'

// Sealed by MexericaDeviceAppsSeal.swift (swift-crypto, Swift 6.2) to the key below, for this call.
const SWIFT_CALL = 'call-sealed-1'
const SWIFT_ANSWER = {
  sealed: {
    key: '7bBEUOlsmzbUnlO7i37TQqBBChTER25CfctiCt99SyQ=',
    box:
      'eRftnD2GVwd9NUi0RTmQpwa5VM77iqh68yKzlTyGCCCV29drOSRlRl8CkehZKu/M99u71H3TTefONO1DZaUwyJYxCF9F' +
      'a+OVghXnJXGgpUQXcXbDPzjX+IZSCV0qA/fq3hJsQ+M0rSGNso5S0zasESM9DAr3wpjY4A==',
  },
}
const FIXED = createPrivateKey({
  key: Buffer.concat([Buffer.from('302e020100300506032b656e04220420', 'hex'), Buffer.alloc(32, 7)]),
  format: 'der',
  type: 'pkcs8',
})
const fixed = (callId: string) =>
  sealFor(callId, { privateKey: FIXED, publicKey: createPublicKey(FIXED) })
const PLACE = { latitude: -23.57, longitude: -46.69, accuracyMeters: 1000 }

describe('the location is sealed to the one call that asked', () => {
  test('what the iPhone sealed opens here, with this call’s key and id only', () => {
    expect(fixed(SWIFT_CALL).key).toBe('E75P6uryBMf9M1j8nAByGIHRdCeBKCJ+xnTzf3/pe20=')
    expect(fixed(SWIFT_CALL).open(SWIFT_ANSWER)).toEqual({
      ...PLACE,
      at: '2026-12-06T10:00:00-03:00',
    })
    expect(fixed('call-sealed-2').open(SWIFT_ANSWER)).toBeUndefined()
    expect(sealFor(SWIFT_CALL).open(SWIFT_ANSWER)).toBeUndefined()
  })

  test('each call has a key of its own, and an answer opens only for it', () => {
    const one = sealFor('call-1')
    const two = sealFor('call-2')

    expect(one.key).not.toBe(two.key)
    expect(one.key).toMatch(/^[A-Za-z0-9+/]{43}=$/)
    expect(one.open(sealedOnIphone(one.key, 'call-1', PLACE))).toEqual(PLACE)
    expect(two.open(sealedOnIphone(one.key, 'call-1', PLACE))).toBeUndefined()
    expect(one.open(sealedOnIphone(one.key, 'call-2', PLACE))).toBeUndefined()
  })

  test('the clear, a changed or cut box, a bad key or a huge box are never opened', () => {
    const seal = sealFor('call-1')
    const { sealed } = sealedOnIphone(seal.key, 'call-1', PLACE)
    const box = Buffer.from(sealed.box, 'base64')
    const flipped = Buffer.from(box)

    flipped[20] = (flipped[20] ?? 0) ^ 1
    for (const data of [
      PLACE,
      null,
      'sealed',
      { sealed: null },
      { sealed: { ...sealed, box: flipped.toString('base64') } },
      { sealed: { ...sealed, box: box.subarray(0, 28).toString('base64') } },
      { sealed: { ...sealed, box: `${sealed.box}!` } },
      { sealed: { ...sealed, key: Buffer.alloc(31, 1).toString('base64') } },
      { sealed: { ...sealed, key: seal.key } },
      { sealed: { ...sealed, box: Buffer.alloc(70_000, 1).toString('base64') } },
    ])
      expect(seal.open(data)).toBeUndefined()
  })
})
