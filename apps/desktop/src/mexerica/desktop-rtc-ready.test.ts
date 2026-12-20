import assert from 'node:assert/strict'
import test from 'node:test'

import { helloWhenReady, reportLive } from './desktop-rtc-ready.ts'

import type { DesktopRtc } from '../lib/desktopRtc'
import type { IpcVncChannel } from '../lib/ipcVncChannel'

function fakes() {
  const sent: object[] = []
  const passed: unknown[] = []
  let hellos = 0
  const channel = {
    onsignal: (signal: unknown) => passed.push(signal),
    signal: (rtc: object) => sent.push(rtc),
  } as unknown as IpcVncChannel
  const rtc = {
    hello: () => {
      hellos += 1
    },
  } as unknown as DesktopRtc

  return { channel, rtc, sent, passed, hellos: () => hellos }
}

test('the viewer says hello only once the server said ready', () => {
  const { channel, rtc, passed, hellos } = fakes()

  helloWhenReady(channel, rtc)
  assert.equal(hellos(), 0)
  channel.onsignal?.({ kind: 'ready' })
  assert.equal(hellos(), 1)
  assert.deepEqual(passed, [])
})

test('an older server never says ready, so no hello goes out; other signals reach the viewer', () => {
  const { channel, rtc, passed, hellos } = fakes()

  helloWhenReady(channel, rtc)
  channel.onsignal?.({ kind: 'config', iceServers: [] })
  channel.onsignal?.(undefined)
  assert.equal(hellos(), 0)
  assert.deepEqual(passed, [{ kind: 'config', iceServers: [] }, undefined])
})

test('a picture that plays is reported as live', () => {
  const { channel, sent } = fakes()

  reportLive(channel)
  assert.deepEqual(sent, [{ kind: 'live' }])
})
