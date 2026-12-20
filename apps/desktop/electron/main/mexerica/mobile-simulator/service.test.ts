// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'

import { MobileSimulatorFailure } from './errors.ts'
import { ProcessRegistry } from './processes.ts'
import { createMobileSimulator } from './service.ts'

import type { CommandSpec, ExecOptions, Runner } from './commands.ts'
import type { ResolvedTools } from './tools.ts'
import type { ChildProcess } from 'node:child_process'

import { adbDevicesText, avdListText, simctlDevicesJson } from './__fixtures__/outputs.ts'

const UDID = '8B1F6D3C-2A4E-4F70-9C11-6D2E3A4B5C6D'
const UNKNOWN_UDID = '11111111-1111-4111-8111-111111111111'
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01])

const READY: ResolvedTools = {
  diagnosis: { ios: 'ready', android: 'ready' },
  xcrun: '/tools/xcrun',
  adb: '/tools/adb',
  emulator: '/tools/emulator',
}

function listFixture(spec: CommandSpec): string | null {
  if (spec.args.includes('--json')) return simctlDevicesJson
  if (spec.args[0] === '-list-avds') return avdListText
  if (spec.args[0] === 'devices') return adbDevicesText

  return null
}

function fakeRunner(answer: (spec: CommandSpec) => Buffer | string | Error = () => PNG) {
  const calls: { spec: CommandSpec; options?: ExecOptions }[] = []
  const runner: Runner = (spec, options) => {
    calls.push({ spec, options })
    const result = listFixture(spec) ?? answer(spec)

    if (result instanceof Error) return Promise.reject(result)

    return Promise.resolve({ stdout: Buffer.from(result), stderr: Buffer.alloc(0) })
  }
  const actions = () =>
    calls.filter((call) => listFixture(call.spec) === null).map((call) => call.spec)

  return { runner, calls, actions }
}

function serviceWith(
  tools: ResolvedTools | (() => Promise<ResolvedTools>) = READY,
  runner: Runner = fakeRunner().runner,
  extra: Partial<Parameters<typeof createMobileSimulator>[0]> = {},
) {
  return createMobileSimulator({
    platform: 'darwin',
    locate: () => Promise.resolve(typeof tools === 'function' ? tools() : tools),
    runner,
    ...extra,
  })
}

const failureCode = (expected: string) => (error: unknown) =>
  error instanceof MobileSimulatorFailure && error.code === expected

test('diagnose exposes only status codes, never resolved tool paths', async () => {
  const service = serviceWith()
  const diagnosis = await service.diagnose()

  assert.deepEqual(diagnosis, { ios: 'ready', android: 'ready' })
  assert.equal(JSON.stringify(diagnosis).includes('/tools/'), false)
})

test('list merges iOS, adb and AVD sources and maps them to prefixed devices', async () => {
  const { runner, calls } = fakeRunner()
  const service = serviceWith(READY, runner)
  const devices = await service.list()

  assert.equal(devices.length, 9)
  assert.deepEqual(
    calls.map((call) => call.spec),
    [
      { file: '/tools/xcrun', args: ['simctl', 'list', 'devices', '--json'] },
      { file: '/tools/adb', args: ['devices', '-l'] },
      { file: '/tools/emulator', args: ['-list-avds'] },
    ],
  )
})

test('rejects invalid device ids and inputs before executing any tool', async () => {
  const { runner, calls } = fakeRunner()
  const service = serviceWith(READY, runner)

  for (const bad of ['ios:-o', 'android:; rm -rf /', 'avd:-list', 'other:x', 'ios']) {
    await assert.rejects(service.screenshot({ deviceId: bad }), failureCode('invalid-input'))
    await assert.rejects(
      service.boot({ deviceId: bad, ownerId: 'owner' }),
      failureCode('invalid-input'),
    )
  }
  await assert.rejects(
    service.appearance({ deviceId: `ios:${UDID}`, appearance: 'system' }),
    failureCode('invalid-input'),
  )
  await assert.rejects(
    service.input({ deviceId: 'android:emulator-5554', input: { type: 'text', text: '; rm' } }),
    failureCode('invalid-input'),
  )
  await assert.rejects(service.input(null), failureCode('invalid-input'))
  await assert.rejects(service.release({ ownerId: '-x' }), failureCode('invalid-input'))
  assert.equal(calls.length, 0)
})

test('rejects known-format device ids that are not in the device lists', async () => {
  const { runner, actions } = fakeRunner()
  const service = serviceWith(READY, runner)
  const ios = `ios:${UNKNOWN_UDID}`
  const android = 'android:UNKNOWN123'

  await assert.rejects(service.screenshot({ deviceId: ios }), failureCode('device-not-found'))
  await assert.rejects(
    service.appearance({ deviceId: ios, appearance: 'dark' }),
    failureCode('device-not-found'),
  )
  await assert.rejects(
    service.boot({ deviceId: ios, ownerId: 'owner-a' }),
    failureCode('device-not-found'),
  )
  await assert.rejects(service.openSimulator({ deviceId: ios }), failureCode('device-not-found'))
  await assert.rejects(service.screenshot({ deviceId: android }), failureCode('device-not-found'))
  await assert.rejects(
    service.appearance({ deviceId: android, appearance: 'dark' }),
    failureCode('device-not-found'),
  )
  await assert.rejects(
    service.input({ deviceId: android, input: { type: 'key', key: 'back' } }),
    failureCode('device-not-found'),
  )
  await assert.rejects(
    service.boot({ deviceId: 'avd:Unknown_AVD', ownerId: 'owner-a' }),
    failureCode('device-not-found'),
  )
  assert.equal(actions().length, 0)
})

test('boots and shuts down iOS only when this service booted it', async () => {
  const { runner, actions } = fakeRunner()
  const service = serviceWith(READY, runner)
  const deviceId = `ios:${UDID}`

  assert.equal(await service.shutdown({ deviceId }), false)
  assert.equal(actions().length, 0)
  assert.equal(await service.boot({ deviceId, ownerId: 'owner-a' }), true)
  assert.equal(await service.boot({ deviceId, ownerId: 'owner-a' }), true)
  assert.deepEqual(actions()[0], { file: '/tools/xcrun', args: ['simctl', 'boot', UDID] })
  assert.equal(actions().length, 1)
  assert.equal(await service.shutdown({ deviceId }), true)
  assert.deepEqual(actions()[1], { file: '/tools/xcrun', args: ['simctl', 'shutdown', UDID] })
  assert.equal(await service.shutdown({ deviceId }), false)
  assert.equal(actions().length, 2)
})

test('boots and stops an AVD process by owner, killing its tracked PID tree', async () => {
  const terminated: ChildProcess[] = []
  let pid = 500
  const registry = new ProcessRegistry(
    (file, args) => {
      const child = Object.assign(new EventEmitter(), {
        pid: pid++,
        kill: () => true,
        ref: () => child,
        unref: () => child,
      })

      assert.equal(file, '/tools/emulator')
      assert.deepEqual(args, ['-avd', 'Pixel_8_API_35', '-no-snapshot-save'])

      return child as unknown as ChildProcess
    },
    (child) => {
      terminated.push(child)

      return Promise.resolve()
    },
  )
  const service = serviceWith(READY, fakeRunner().runner, { registry })
  const deviceId = 'avd:Pixel_8_API_35'

  assert.equal(await service.boot({ deviceId, ownerId: 'owner-a' }), true)
  assert.equal(await service.boot({ deviceId, ownerId: 'owner-a' }), false)
  assert.deepEqual(registry.activePids(), [500])
  assert.equal(await service.release({ ownerId: 'owner-a' }), true)
  assert.equal(terminated.length, 1)
  assert.deepEqual(registry.activePids(), [])
  assert.equal(await service.boot({ deviceId, ownerId: 'owner-a' }), true)
  assert.equal(await service.shutdown({ deviceId }), true)
  assert.equal(terminated.length, 2)
  assert.equal(await service.shutdown({ deviceId }), false)
})

test('captures PNG screenshots from iOS and Android and rejects non-PNG output', async () => {
  const ok = fakeRunner()
  const service = serviceWith(READY, ok.runner)
  const ios = await service.screenshot({ deviceId: `ios:${UDID}` })

  assert.ok(ios instanceof Uint8Array)
  assert.deepEqual([...ios], [...PNG])
  await service.screenshot({ deviceId: 'android:emulator-5554' })
  assert.deepEqual(ok.actions()[0], {
    file: '/tools/xcrun',
    args: ['simctl', 'io', UDID, 'screenshot', '--type=png', '-'],
  })
  assert.deepEqual(ok.actions()[1], {
    file: '/tools/adb',
    args: ['-s', 'emulator-5554', 'exec-out', 'screencap', '-p'],
  })
  const bad = serviceWith(READY, fakeRunner(() => 'not a png').runner)

  await assert.rejects(bad.screenshot({ deviceId: 'android:emulator-5554' }), failureCode('failed'))
  await assert.rejects(
    service.screenshot({ deviceId: 'avd:Pixel_8_API_35' }),
    failureCode('unsupported'),
  )
})

test('appearance and Android input use the validated argv arrays', async () => {
  const { runner, actions } = fakeRunner()
  const service = serviceWith(READY, runner)
  const androidId = 'android:emulator-5554'

  await service.appearance({ deviceId: `ios:${UDID}`, appearance: 'dark' })
  await service.appearance({ deviceId: androidId, appearance: 'light' })
  await service.input({ deviceId: androidId, input: { type: 'tap', x: 10, y: 20 } })
  await service.input({ deviceId: androidId, input: { type: 'text', text: 'Hi there' } })
  await service.input({ deviceId: androidId, input: { type: 'key', key: 'back' } })
  await service.input({ deviceId: androidId, input: { type: 'rotate', rotation: 'landscape' } })
  assert.deepEqual(
    actions().map((spec) => spec.args),
    [
      ['simctl', 'ui', UDID, 'appearance', 'dark'],
      ['-s', 'emulator-5554', 'shell', 'cmd', 'uimode', 'night', 'no'],
      ['-s', 'emulator-5554', 'shell', 'input', 'tap', '10', '20'],
      ['-s', 'emulator-5554', 'shell', 'input', 'text', 'Hi%sthere'],
      ['-s', 'emulator-5554', 'shell', 'input', 'keyevent', '4'],
      ['-s', 'emulator-5554', 'shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0'],
      ['-s', 'emulator-5554', 'shell', 'settings', 'put', 'system', 'user_rotation', '1'],
    ],
  )
})

test('rejects all iOS touch, typing, key and rotation input as unsupported', async () => {
  const { runner, calls } = fakeRunner()
  const service = serviceWith(READY, runner)
  const deviceId = `ios:${UDID}`

  for (const input of [
    { type: 'tap', x: 1, y: 2 },
    { type: 'text', text: 'hello' },
    { type: 'key', key: 'home' },
    { type: 'rotate', rotation: 'landscape' },
  ])
    await assert.rejects(service.input({ deviceId, input }), failureCode('unsupported'))
  assert.equal(calls.length, 0)
})

test('opens the iOS Simulator on darwin only and rejects Android device ids', async () => {
  const { runner, actions } = fakeRunner()
  const service = serviceWith(READY, runner)

  assert.equal(await service.openSimulator({ deviceId: `ios:${UDID}` }), true)
  assert.deepEqual(actions()[0], {
    file: '/usr/bin/open',
    args: ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', UDID],
  })
  await assert.rejects(
    service.openSimulator({ deviceId: 'android:emulator-5554' }),
    failureCode('unsupported'),
  )
  const linux = serviceWith(READY, runner, { platform: 'linux' })

  await assert.rejects(
    linux.openSimulator({ deviceId: `ios:${UDID}` }),
    failureCode('unsupported-platform'),
  )
})

test('maps missing tools to the documented error codes', async () => {
  const adbOnly: ResolvedTools = {
    diagnosis: { ios: 'unsupported-platform', android: 'emulator-missing' },
    xcrun: null,
    adb: '/tools/adb',
    emulator: null,
  }
  const linux = serviceWith(adbOnly, fakeRunner().runner, { platform: 'linux' })

  await assert.rejects(
    linux.boot({ deviceId: `ios:${UDID}`, ownerId: 'a' }),
    failureCode('unsupported-platform'),
  )
  await assert.rejects(
    linux.boot({ deviceId: 'avd:Pixel_8_API_35', ownerId: 'a' }),
    failureCode('emulator-missing'),
  )
  assert.equal(
    await linux.input({ deviceId: 'android:R58M12ABCDE', input: { type: 'key', key: 'home' } }),
    true,
  )
  const xcodeMissing: ResolvedTools = {
    diagnosis: { ios: 'xcode-missing', android: 'sdk-missing' },
    xcrun: null,
    adb: null,
    emulator: null,
  }
  const mac = serviceWith(xcodeMissing, fakeRunner().runner)

  await assert.rejects(
    mac.boot({ deviceId: `ios:${UDID}`, ownerId: 'a' }),
    failureCode('xcode-missing'),
  )
  await assert.rejects(
    mac.input({ deviceId: 'android:R58M12ABCDE', input: { type: 'key', key: 'home' } }),
    failureCode('sdk-missing'),
  )
})

test('release and stopAll kill tracked processes with no orphans', async () => {
  const terminated: ChildProcess[] = []
  let pid = 700
  const registry = new ProcessRegistry(
    () =>
      Object.assign(new EventEmitter(), {
        pid: pid++,
        kill: () => true,
        ref: () => registry,
        unref: () => registry,
      }) as unknown as ChildProcess,
    (child) => {
      terminated.push(child)

      return Promise.resolve()
    },
  )
  const service = serviceWith(READY, fakeRunner().runner, { registry })

  await service.boot({ deviceId: 'avd:Pixel_8_API_35', ownerId: 'owner-a' })
  await service.boot({ deviceId: 'avd:Tablet_API_34', ownerId: 'owner-b' })
  assert.equal(await service.release({ ownerId: 'owner-a' }), true)
  assert.equal(terminated.length, 1)
  await service.stopAll()
  assert.equal(terminated.length, 2)
  assert.deepEqual(registry.activePids(), [])
})
