import assert from 'node:assert/strict'
import test from 'node:test'

import { desktopWebrtcEnabled } from './desktop-webrtc.ts'

test('a computer serves WebRTC unless its owner turned it off', () => {
  assert.equal(desktopWebrtcEnabled({}), true)
  assert.equal(desktopWebrtcEnabled({ MEXERICA_DESKTOP_WEBRTC: '1' }), true)
  for (const off of ['0', 'false', 'OFF', ' 0 '])
    assert.equal(desktopWebrtcEnabled({ MEXERICA_DESKTOP_WEBRTC: off }), false, off)
})
