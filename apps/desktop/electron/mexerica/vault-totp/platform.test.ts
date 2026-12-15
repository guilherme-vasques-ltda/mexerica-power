import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MIN_WINDOWS_BUILD, captureExcluded, totpSupported } from './platform.ts'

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

test('plain Node, a dev build or tests never keep codes, whatever the system', () => {
  assert.equal(totpSupported('win32', '10.0.26100'), false)
  assert.equal(totpSupported(), false)
})
