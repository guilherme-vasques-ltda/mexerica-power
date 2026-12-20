// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'

import { locateTools } from './tools.ts'

function existsSet(files: string[]) {
  const set = new Set(files)

  return (file: string) => set.has(file)
}

test('locates iOS on darwin only after xcrun simctl help succeeds', async () => {
  const probes: { file: string; args: string[]; timeout: number }[] = []
  const ready = await locateTools({
    platform: 'darwin',
    env: {},
    homedir: '/Users/sample',
    fileExists: () => false,
    probe: (file, args, timeout) => {
      probes.push({ file, args, timeout })

      return Promise.resolve(true)
    },
  })

  assert.equal(ready.diagnosis.ios, 'ready')
  assert.equal(ready.xcrun, '/usr/bin/xcrun')
  assert.deepEqual(probes, [{ file: '/usr/bin/xcrun', args: ['simctl', 'help'], timeout: 5_000 }])
  const missing = await locateTools({
    platform: 'darwin',
    env: {},
    homedir: '/Users/sample',
    fileExists: () => false,
    probe: () => Promise.resolve(false),
  })

  assert.equal(missing.diagnosis.ios, 'xcode-missing')
  assert.equal(missing.xcrun, null)
})

test('marks iOS unsupported on non-darwin platforms without probing xcrun', async () => {
  let probed = false
  const tools = await locateTools({
    platform: 'linux',
    env: {},
    homedir: '/home/sample',
    fileExists: () => false,
    probe: () => {
      probed = true

      return Promise.resolve(true)
    },
  })

  assert.equal(tools.diagnosis.ios, 'unsupported-platform')
  assert.equal(tools.xcrun, null)
  assert.equal(probed, false)
})

test('resolves Android tools from env, then default SDK location, then PATH', async () => {
  const envRoot = '/opt/android-sdk'
  const fallback = '/home/sample/Android/Sdk'
  const fromEnv = await locateTools({
    platform: 'linux',
    env: { ANDROID_HOME: envRoot },
    homedir: '/home/sample',
    fileExists: existsSet([
      path.posix.join(envRoot, 'platform-tools', 'adb'),
      path.posix.join(fallback, 'emulator', 'emulator'),
    ]),
  })

  assert.deepEqual(fromEnv.diagnosis, { ios: 'unsupported-platform', android: 'ready' })
  assert.equal(fromEnv.adb, path.posix.join(envRoot, 'platform-tools', 'adb'))
  assert.equal(fromEnv.emulator, path.posix.join(fallback, 'emulator', 'emulator'))
  const priority = await locateTools({
    platform: 'linux',
    env: { ANDROID_HOME: '/opt/first', ANDROID_SDK_ROOT: '/opt/second' },
    homedir: '/home/sample',
    fileExists: existsSet([
      path.posix.join('/opt/second', 'platform-tools', 'adb'),
      path.posix.join('/opt/second', 'emulator', 'emulator'),
    ]),
  })

  assert.equal(priority.adb, path.posix.join('/opt/second', 'platform-tools', 'adb'))
  const fromPath = await locateTools({
    platform: 'darwin',
    env: { PATH: '/usr/local/bin:/opt/homebrew/bin' },
    homedir: '/Users/sample',
    fileExists: existsSet(['/opt/homebrew/bin/adb', '/opt/homebrew/bin/emulator']),
    probe: () => Promise.resolve(true),
  })

  assert.equal(fromPath.diagnosis.android, 'ready')
  assert.equal(fromPath.adb, '/opt/homebrew/bin/adb')
  assert.equal(fromPath.emulator, '/opt/homebrew/bin/emulator')
})

test('uses each platform default SDK directory and Windows .exe names', async () => {
  const macDefault = path.posix.join('/Users/sample', 'Library', 'Android', 'sdk')
  const mac = await locateTools({
    platform: 'darwin',
    env: {},
    homedir: '/Users/sample',
    fileExists: existsSet([
      path.posix.join(macDefault, 'platform-tools', 'adb'),
      path.posix.join(macDefault, 'emulator', 'emulator'),
    ]),
    probe: () => Promise.resolve(true),
  })

  assert.equal(mac.adb, path.posix.join(macDefault, 'platform-tools', 'adb'))
  const local = 'C:\\Users\\sample\\AppData\\Local'
  const winDefault = path.win32.join(local, 'Android', 'Sdk')
  const win = await locateTools({
    platform: 'win32',
    env: { LOCALAPPDATA: local },
    homedir: 'C:\\Users\\sample',
    fileExists: existsSet([
      path.win32.join(winDefault, 'platform-tools', 'adb.exe'),
      path.win32.join(winDefault, 'emulator', 'emulator.exe'),
    ]),
  })

  assert.equal(win.diagnosis.android, 'ready')
  assert.equal(win.adb, path.win32.join(winDefault, 'platform-tools', 'adb.exe'))
  assert.equal(win.emulator, path.win32.join(winDefault, 'emulator', 'emulator.exe'))
})

test('distinguishes sdk-missing from emulator-missing', async () => {
  const sdk = await locateTools({
    platform: 'linux',
    env: {},
    homedir: '/home/sample',
    fileExists: () => false,
  })

  assert.equal(sdk.diagnosis.android, 'sdk-missing')
  assert.equal(sdk.adb, null)
  const adbOnly = await locateTools({
    platform: 'linux',
    env: { ANDROID_HOME: '/opt/android-sdk' },
    homedir: '/home/sample',
    fileExists: existsSet(['/opt/android-sdk/platform-tools/adb']),
  })

  assert.equal(adbOnly.diagnosis.android, 'emulator-missing')
  assert.equal(adbOnly.adb, '/opt/android-sdk/platform-tools/adb')
  assert.equal(adbOnly.emulator, null)
})

test('ignores relative ANDROID_HOME and ANDROID_SDK_ROOT values', async () => {
  const fallback = '/home/sample/Android/Sdk'
  const tools = await locateTools({
    platform: 'linux',
    env: { ANDROID_HOME: 'relative/sdk', ANDROID_SDK_ROOT: './sdk' },
    homedir: '/home/sample',
    fileExists: existsSet([
      path.posix.join(fallback, 'platform-tools', 'adb'),
      path.posix.join(fallback, 'emulator', 'emulator'),
    ]),
  })

  assert.equal(tools.diagnosis.android, 'ready')
  assert.equal(tools.adb, path.posix.join(fallback, 'platform-tools', 'adb'))
  assert.equal(tools.emulator, path.posix.join(fallback, 'emulator', 'emulator'))
})
