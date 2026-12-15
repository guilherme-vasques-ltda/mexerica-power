import assert from 'node:assert/strict'
import { test } from 'node:test'

import { AddressInUseDetector, parseAddressConflict, RecentConflicts } from './address-in-use.ts'

test('fragmented ANSI and split IPv6 output are assembled without leaking text', () => {
  const detector = new AddressInUseDetector()

  assert.deepEqual(detector.push('Error: \x1b['), [])
  assert.deepEqual(detector.push('31mlisten EADD'), [])
  assert.deepEqual(detector.push('RINUSE: address already in use :::30'), [])
  assert.deepEqual(detector.push('00\x1b[0m\r\n'), [{ address: '::', port: 3000 }])
  assert.equal(detector.flush(), null)
})

test('address and port are optional and invalid ports are never inferred', () => {
  assert.deepEqual(
    parseAddressConflict('Error: listen EADDRINUSE: address already in use 127.0.0.1:5173'),
    { address: '127.0.0.1', port: 5173 },
  )
  assert.deepEqual(parseAddressConflict('bind: address already in use'), {})
  assert.deepEqual(parseAddressConflict('listen EADDRINUSE 127.0.0.1:70000'), {})
  assert.deepEqual(parseAddressConflict('listen EADDRINUSE port 8000'), { port: 8000 })
  assert.equal(parseAddressConflict('Port 3000 documentation describes EADDRINUSE'), null)
  assert.equal(parseAddressConflict('Open database: address already in use'), null)
})

test('duplicate diagnoses are suppressed per origin and port for 30 seconds', () => {
  const recent = new RecentConflicts()

  assert.equal(recent.accept(8080, 0), true)
  assert.equal(recent.accept(8080, 29_999), false)
  assert.equal(recent.accept(8081, 1), true)
  assert.equal(recent.accept(undefined, 2), true)
  assert.equal(recent.accept(8080, 30_000), true)
})
