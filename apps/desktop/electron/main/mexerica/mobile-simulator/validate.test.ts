// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MobileSimulatorFailure } from './errors.ts'
import {
  encodeAdbText,
  parseDeviceId,
  requireAdbSerial,
  requireAppearance,
  requireAvdName,
  requireCoordinate,
  requireInput,
  requireOwnerId,
  requireUdid,
} from './validate.ts'

const invalid = (error: unknown) =>
  error instanceof MobileSimulatorFailure && error.code === 'invalid-input'

const UDID = '8B1F6D3C-2A4E-4F70-9C11-6D2E3A4B5C6D'
const INJECTIONS = [
  '-o',
  '-s',
  '; rm -rf /',
  '$(x)',
  '`id`',
  'a b',
  'a\nb',
  'a\rb',
  'a\u0000b',
  '../etc/passwd',
  'x'.repeat(65),
  '',
]

test('validates UDIDs as UUIDs', () => {
  assert.equal(requireUdid(UDID), UDID)
  assert.equal(requireUdid(UDID.toLowerCase()), UDID.toLowerCase())
  for (const value of ['', 'not-a-udid', `${UDID}x`, `${UDID}\n`, 42])
    assert.throws(() => requireUdid(value), invalid)
})

test('validates adb serials and rejects leading dashes and shell injections', () => {
  for (const value of ['emulator-5554', 'R58M12ABCDE', '192.168.1.2:5555'])
    assert.equal(requireAdbSerial(value), value)
  for (const value of INJECTIONS) assert.throws(() => requireAdbSerial(value), invalid)
})

test('validates AVD names and rejects leading dashes and path separators', () => {
  for (const value of ['Pixel_8_API_35', 'Tablet-API.34', 'A_b-1.2'])
    assert.equal(requireAvdName(value), value)
  for (const value of INJECTIONS) assert.throws(() => requireAvdName(value), invalid)
  assert.throws(() => requireAvdName('a/b'), invalid)
  assert.throws(() => requireAvdName('a\\b'), invalid)
})

test('parses only known platform-prefixed device ids', () => {
  assert.deepEqual(parseDeviceId(`ios:${UDID}`), {
    id: `ios:${UDID}`,
    platform: 'ios',
    value: UDID,
  })
  assert.deepEqual(parseDeviceId('android:emulator-5554'), {
    id: 'android:emulator-5554',
    platform: 'android',
    value: 'emulator-5554',
  })
  assert.deepEqual(parseDeviceId('avd:Pixel_8_API_35'), {
    id: 'avd:Pixel_8_API_35',
    platform: 'avd',
    value: 'Pixel_8_API_35',
  })
  for (const value of ['ios:', 'linux:foo', 'ios:-o', 'android:;rm', 'avd:-list', 'ios', '', 12])
    assert.throws(() => parseDeviceId(value), invalid)
})

test('validates tap coordinates as finite integers within 0..10000', () => {
  assert.equal(requireCoordinate(0), 0)
  assert.equal(requireCoordinate(10_000), 10_000)
  for (const value of [-1, 10_001, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '10', null])
    assert.throws(() => requireCoordinate(value), invalid)
})

test('text input allows only [A-Za-z0-9 .,@_-], max 200 chars, and encodes spaces as %s', () => {
  // Chosen allowlist over backslash escaping: adb shell re-parses the command, so
  // every shell metacharacter stays out and spaces use adb's %s escape.
  assert.equal(encodeAdbText('Hello, world_1-2.3@x'), 'Hello,%sworld_1-2.3@x')
  assert.equal(requireInput({ type: 'text', text: 'a'.repeat(200) }).type, 'text')
  for (const value of [
    '',
    'a'.repeat(201),
    '; rm',
    '$(x)',
    '`id`',
    'a\nb',
    'a\tb',
    "it's",
    '"x"',
    'a|b',
    'a&b',
    '100%',
    '-flag',
  ]) {
    assert.throws(() => encodeAdbText(value), invalid)
  }
})

test('validates appearance, owner ids and renderer input payloads', () => {
  assert.equal(requireAppearance('light'), 'light')
  assert.equal(requireAppearance('dark'), 'dark')
  for (const value of ['system', '', null]) assert.throws(() => requireAppearance(value), invalid)
  assert.equal(requireOwnerId('conv-1_a.b:c'), 'conv-1_a.b:c')
  for (const value of [...INJECTIONS.filter((item) => item.length < 65), 'x'.repeat(129)])
    assert.throws(() => requireOwnerId(value), invalid)
  assert.deepEqual(requireInput({ type: 'tap', x: 10, y: 20 }), { type: 'tap', x: 10, y: 20 })
  assert.deepEqual(requireInput({ type: 'key', key: 'back' }), { type: 'key', key: 'back' })
  assert.deepEqual(requireInput({ type: 'rotate', rotation: 'landscape' }), {
    type: 'rotate',
    rotation: 'landscape',
  })
  for (const value of [
    null,
    [],
    { type: 'tap', x: 1.2, y: 0 },
    { type: 'key', key: 'power' },
    { type: 'rotate', rotation: 'upside-down' },
    { type: 'other' },
  ])
    assert.throws(() => requireInput(value), invalid)
})
