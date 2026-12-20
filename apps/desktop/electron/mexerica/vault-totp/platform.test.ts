import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MIN_WINDOWS_BUILD, captureExcluded, totpFlagOn, totpSupported } from './platform.ts'

/** The packaged app: Electron, not started as `electron .`. */
const PACKAGED = { versions: { ...process.versions, electron: '39.0.0' }, defaultApp: false }
const WINDOWS = { platform: 'win32', version: '10.0.26100', proc: PACKAGED } as const

test('only Windows 10 2004 and later keep the setup window out of every capture', () => {
  assert.equal(MIN_WINDOWS_BUILD, 19041)
  assert.equal(captureExcluded('win32', '10.0.19041'), true)
  assert.equal(captureExcluded('win32', '10.0.26100'), true)
  assert.equal(captureExcluded('win32', '10.0.19040'), false)
  assert.equal(captureExcluded('win32', '10.0.18363'), false)
  assert.equal(captureExcluded('win32', 'garbage'), false)
})

test('macOS and Linux stay closed: their capture exclusion is not a guarantee', () => {
  for (const version of ['23.6.0', '24.1.0', '25.0.0'])
    assert.equal(captureExcluded('darwin', version), false)
  assert.equal(captureExcluded('linux', '6.8.0-45-generic'), false)
  assert.equal(captureExcluded('freebsd', '14.0'), false)
})

test('off unless MEXERICA_VAULT_TOTP turns it on, even on a supported Windows', () => {
  for (const flag of [undefined, '', '0', 'false', 'yes', 'TRUE', ' 1', 'on'])
    assert.equal(totpSupported({ ...WINDOWS, flag }), false, String(flag))
  assert.equal(totpFlagOn(undefined), false)
  // The default reads the environment, where tests never set it.
  assert.equal(totpSupported({ platform: 'win32', version: '10.0.26100', proc: PACKAGED }), false)
})

test('turned on, it still needs Windows 10 2004+ and the packaged app', () => {
  for (const flag of ['true', '1']) {
    assert.equal(totpFlagOn(flag), true)
    assert.equal(totpSupported({ ...WINDOWS, flag }), true, flag)
    assert.equal(totpSupported({ ...WINDOWS, flag, version: '10.0.19040' }), false)
    assert.equal(totpSupported({ ...WINDOWS, flag, platform: 'darwin', version: '24.1.0' }), false)
    assert.equal(totpSupported({ ...WINDOWS, flag, platform: 'linux', version: '6.8.0' }), false)
    // A dev build (`electron .`) or plain Node.
    assert.equal(
      totpSupported({ ...WINDOWS, flag, proc: { ...PACKAGED, defaultApp: true } }),
      false,
    )
    assert.equal(totpSupported({ ...WINDOWS, flag, proc: process }), false)
  }
})
