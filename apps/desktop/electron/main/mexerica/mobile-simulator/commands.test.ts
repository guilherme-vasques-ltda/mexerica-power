// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  androidAppearanceCommand,
  androidInputCommands,
  androidKeyCommand,
  androidListCommand,
  androidRotateCommands,
  androidScreenshotCommand,
  androidTapCommand,
  androidTextCommand,
  androidWmSizeCommand,
  avdListCommand,
  bootIosCommand,
  iosAppearanceCommand,
  iosListCommand,
  iosScreenshotCommand,
  mapPoint,
  openSimulatorCommand,
  runCommand,
  shutdownIosCommand,
  startAvdCommand,
} from './commands.ts'
import { MobileSimulatorFailure } from './errors.ts'

const UDID = '8B1F6D3C-2A4E-4F70-9C11-6D2E3A4B5C6D'

test('builds exact argv arrays for every simulator command', () => {
  assert.deepEqual(iosListCommand('/x/bin/xcrun'), {
    file: '/x/bin/xcrun',
    args: ['simctl', 'list', 'devices', '--json'],
  })
  assert.deepEqual(androidListCommand('/x/adb'), { file: '/x/adb', args: ['devices', '-l'] })
  assert.deepEqual(avdListCommand('/x/emulator'), { file: '/x/emulator', args: ['-list-avds'] })
  assert.deepEqual(bootIosCommand('xcrun', UDID), {
    file: 'xcrun',
    args: ['simctl', 'boot', UDID],
  })
  assert.deepEqual(shutdownIosCommand('xcrun', UDID), {
    file: 'xcrun',
    args: ['simctl', 'shutdown', UDID],
  })
  assert.deepEqual(startAvdCommand('emulator', 'Pixel_8_API_35'), {
    file: 'emulator',
    args: ['-avd', 'Pixel_8_API_35', '-no-snapshot-save'],
  })
  assert.deepEqual(iosScreenshotCommand('xcrun', UDID), {
    file: 'xcrun',
    args: ['simctl', 'io', UDID, 'screenshot', '--type=png', '-'],
  })
  assert.deepEqual(androidScreenshotCommand('adb', 'emulator-5554'), {
    file: 'adb',
    args: ['-s', 'emulator-5554', 'exec-out', 'screencap', '-p'],
  })
  assert.deepEqual(iosAppearanceCommand('xcrun', UDID, 'dark'), {
    file: 'xcrun',
    args: ['simctl', 'ui', UDID, 'appearance', 'dark'],
  })
  assert.deepEqual(androidAppearanceCommand('adb', 'emulator-5554', 'dark'), {
    file: 'adb',
    args: ['-s', 'emulator-5554', 'shell', 'cmd', 'uimode', 'night', 'yes'],
  })
  assert.deepEqual(androidAppearanceCommand('adb', 'emulator-5554', 'light'), {
    file: 'adb',
    args: ['-s', 'emulator-5554', 'shell', 'cmd', 'uimode', 'night', 'no'],
  })
  assert.deepEqual(androidTapCommand('adb', 'emulator-5554', 12, 34), {
    file: 'adb',
    args: ['-s', 'emulator-5554', 'shell', 'input', 'tap', '12', '34'],
  })
  assert.deepEqual(androidTextCommand('adb', 'emulator-5554', 'Hi there'), {
    file: 'adb',
    args: ['-s', 'emulator-5554', 'shell', 'input', 'text', 'Hi%sthere'],
  })
  assert.deepEqual(androidKeyCommand('adb', 'emulator-5554', 'back'), {
    file: 'adb',
    args: ['-s', 'emulator-5554', 'shell', 'input', 'keyevent', '4'],
  })
  assert.deepEqual(androidKeyCommand('adb', 'emulator-5554', 'home'), {
    file: 'adb',
    args: ['-s', 'emulator-5554', 'shell', 'input', 'keyevent', '3'],
  })
  assert.deepEqual(androidRotateCommands('adb', 'emulator-5554', 'landscape'), [
    {
      file: 'adb',
      args: [
        '-s',
        'emulator-5554',
        'shell',
        'settings',
        'put',
        'system',
        'accelerometer_rotation',
        '0',
      ],
    },
    {
      file: 'adb',
      args: ['-s', 'emulator-5554', 'shell', 'settings', 'put', 'system', 'user_rotation', '1'],
    },
  ])
  assert.equal(androidRotateCommands('adb', 'emulator-5554', 'portrait')[1]?.args.at(-1), '0')
  assert.deepEqual(openSimulatorCommand(UDID), {
    file: '/usr/bin/open',
    args: ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', UDID],
  })
  assert.deepEqual(androidWmSizeCommand('adb', 'emulator-5554'), {
    file: 'adb',
    args: ['-s', 'emulator-5554', 'shell', 'wm', 'size'],
  })
})

test('builds android input command lists for each gesture', () => {
  assert.deepEqual(androidInputCommands('adb', 'emulator-5554', { type: 'tap', x: 1, y: 2 }), [
    androidTapCommand('adb', 'emulator-5554', 1, 2),
  ])
  assert.deepEqual(androidInputCommands('adb', 'emulator-5554', { type: 'text', text: 'a b' }), [
    androidTextCommand('adb', 'emulator-5554', 'a b'),
  ])
  assert.deepEqual(androidInputCommands('adb', 'emulator-5554', { type: 'key', key: 'home' }), [
    androidKeyCommand('adb', 'emulator-5554', 'home'),
  ])
  assert.deepEqual(
    androidInputCommands('adb', 'emulator-5554', { type: 'rotate', rotation: 'portrait' }),
    androidRotateCommands('adb', 'emulator-5554', 'portrait'),
  )
})

test('runs commands without a shell and maps failures and timeouts to error codes', async () => {
  const ok = await runCommand({
    file: process.execPath,
    args: ['-e', 'process.stdout.write("ok"); process.stderr.write("note")'],
  })

  assert.equal(ok.stdout.toString('utf8'), 'ok')
  assert.equal(ok.stderr.toString('utf8'), 'note')
  await assert.rejects(
    runCommand({
      file: process.execPath,
      args: ['-e', 'process.stderr.write("private-stderr"); process.exit(2)'],
    }),
    (error: unknown) =>
      error instanceof MobileSimulatorFailure &&
      error.code === 'failed' &&
      error.message === 'failed',
  )
  await assert.rejects(
    runCommand(
      { file: process.execPath, args: ['-e', 'setTimeout(() => {}, 5000)'] },
      { timeoutMs: 50 },
    ),
    (error: unknown) => error instanceof MobileSimulatorFailure && error.code === 'timeout',
  )
  await assert.rejects(
    runCommand(
      { file: process.execPath, args: ['-e', 'process.stdout.write("x".repeat(4096))'] },
      { maxBuffer: 128 },
    ),
    (error: unknown) =>
      error instanceof MobileSimulatorFailure &&
      (error.code === 'failed' || error.code === 'timeout'),
  )
})

test('mapPoint scales view coordinates to portrait and rotated landscape device pixels', () => {
  assert.deepEqual(mapPoint(100, 200, 360, 800, 1080, 2400, 'portrait'), { x: 300, y: 600 })
  assert.deepEqual(mapPoint(100, 200, 800, 360, 1080, 2400, 'landscape'), { x: 300, y: 600 })
  assert.deepEqual(mapPoint(0, 0, 100, 200, 1000, 2000, 'portrait'), { x: 0, y: 0 })
  assert.deepEqual(mapPoint(100, 200, 100, 200, 1000, 2000, 'portrait'), { x: 999, y: 1999 })
  assert.deepEqual(mapPoint(-50, -50, 100, 200, 1000, 2000, 'portrait'), { x: 0, y: 0 })
  for (const dims of [
    [0, 0, 0, 200, 1000, 2000],
    [0, 0, 100, 200, 0, 2000],
    [Number.NaN, 0, 100, 200, 1000, 2000],
  ])
    assert.throws(
      () => mapPoint(dims[0]!, dims[1]!, dims[2]!, dims[3]!, dims[4]!, dims[5]!, 'portrait'),
      (error: unknown) => error instanceof MobileSimulatorFailure && error.code === 'invalid-input',
    )
  assert.throws(
    () => mapPoint(0, 0, 100, 200, 1000, 2000, 'sideways' as never),
    (error: unknown) => error instanceof MobileSimulatorFailure && error.code === 'invalid-input',
  )
})
