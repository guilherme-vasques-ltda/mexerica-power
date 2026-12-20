// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  adbDevicesText,
  avdListText,
  simctlDevicesJson,
  wmSizePhysicalText,
  wmSizeText,
} from './__fixtures__/outputs.ts'
import {
  parseAdbDevices,
  parseAvdNames,
  parseSimctlDevices,
  parseWmSize,
  toDevices,
} from './parse.ts'

test('parses simctl devices, converts runtimes to human names and drops unavailable ones', () => {
  const devices = parseSimctlDevices(simctlDevicesJson)

  assert.deepEqual(devices, [
    {
      udid: '8B1F6D3C-2A4E-4F70-9C11-6D2E3A4B5C6D',
      name: 'iPhone 17 Pro',
      runtime: 'iOS 27.2',
      state: 'booted',
    },
    {
      udid: 'C4D2E8F0-1B3A-4C5D-8E9F-0A1B2C3D4E5F',
      name: 'iPhone 17',
      runtime: 'iOS 27.2',
      state: 'shutdown',
    },
    {
      udid: 'F0E1D2C3-B4A5-4678-90AB-CDEF01234567',
      name: 'iPhone 16',
      runtime: 'iOS 26.5',
      state: 'shutdown',
    },
  ])
})

test('rejects malformed simctl output with failed', () => {
  for (const output of ['not json', '{}', '{"devices":[]}']) {
    assert.throws(
      () => parseSimctlDevices(output),
      (error: unknown) =>
        error instanceof Error && 'code' in error && (error as { code: string }).code === 'failed',
    )
  }
})

test('parses adb devices with state, model and emulator kind', () => {
  assert.deepEqual(parseAdbDevices(adbDevicesText), [
    {
      serial: 'emulator-5554',
      state: 'device',
      model: 'Pixel 8',
      kind: 'emulator',
    },
    {
      serial: 'R58M12ABCDE',
      state: 'device',
      model: 'SM G973F',
      kind: 'physical',
    },
    { serial: 'ZX1G22OFFLINE', state: 'offline', model: 'ZX1G22OFFLINE', kind: 'physical' },
    { serial: 'R5CT99UNAUTH', state: 'unauthorized', model: 'R5CT99UNAUTH', kind: 'physical' },
  ])
})

test('parses AVD names and ignores INFO/WARNING lines', () => {
  assert.deepEqual(parseAvdNames(avdListText), ['Pixel_8_API_35', 'Tablet_API_34'])
})

test('parses wm size preferring override and falls back to physical', () => {
  assert.deepEqual(parseWmSize(wmSizeText), { width: 720, height: 1600 })
  assert.deepEqual(parseWmSize(wmSizePhysicalText), { width: 1080, height: 2400 })
  assert.equal(parseWmSize('WARNING: nothing here'), null)
  assert.equal(parseWmSize('Physical size: 0x2400'), null)
})

test('merges all sources with platform-prefixed ids', () => {
  const devices = toDevices({
    ios: parseSimctlDevices(simctlDevicesJson),
    android: parseAdbDevices(adbDevicesText),
    avds: parseAvdNames(avdListText),
  })

  assert.equal(devices.length, 9)
  assert.deepEqual(
    devices.map((device) => device.id),
    [
      'ios:8B1F6D3C-2A4E-4F70-9C11-6D2E3A4B5C6D',
      'ios:C4D2E8F0-1B3A-4C5D-8E9F-0A1B2C3D4E5F',
      'ios:F0E1D2C3-B4A5-4678-90AB-CDEF01234567',
      'android:emulator-5554',
      'android:R58M12ABCDE',
      'android:ZX1G22OFFLINE',
      'android:R5CT99UNAUTH',
      'avd:Pixel_8_API_35',
      'avd:Tablet_API_34',
    ],
  )
  assert.deepEqual(devices[0], {
    id: 'ios:8B1F6D3C-2A4E-4F70-9C11-6D2E3A4B5C6D',
    platform: 'ios',
    kind: 'simulator',
    name: 'iPhone 17 Pro',
    runtime: 'iOS 27.2',
    state: 'booted',
  })
  assert.equal(devices[3]?.kind, 'emulator')
  assert.equal(devices[7]?.kind, 'avd')
  assert.equal(devices[7]?.runtime, null)
})
