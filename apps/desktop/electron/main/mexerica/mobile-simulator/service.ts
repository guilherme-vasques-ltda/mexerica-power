// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  androidAppearanceCommand,
  androidInputCommands,
  androidScreenshotCommand,
  bootIosCommand,
  iosAppearanceCommand,
  iosScreenshotCommand,
  openSimulatorCommand,
  runCommand,
  shutdownIosCommand,
  startAvdCommand,
} from './commands.ts'
import { listDevices, requireKnownDevice } from './devices.ts'
import { MobileSimulatorFailure } from './errors.ts'
import { ProcessRegistry } from './processes.ts'
import { locateTools, publicDiagnosis } from './tools.ts'
import {
  parseDeviceId,
  requireAppearance,
  requireInput,
  requireOwnerId,
  requireRecord,
} from './validate.ts'

import type {
  MobileSimulatorAppearance,
  MobileSimulatorDevice,
  MobileSimulatorDiagnosis,
  MobileSimulatorInput,
} from '../../../../src/mexerica/mobile-simulator/contract.ts'
import type { CommandSpec, ExecOptions, Runner } from './commands.ts'
import type { ProcessRegistry as Registry } from './processes.ts'
import type { ResolvedTools, ToolDiscoveryOptions } from './tools.ts'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export type MobileSimulatorOptions = ToolDiscoveryOptions & {
  locate?: () => Promise<ResolvedTools>
  runner?: Runner
  registry?: Registry
  execOptions?: ExecOptions
}

export type MobileSimulatorService = {
  diagnose(): Promise<MobileSimulatorDiagnosis>
  list(): Promise<MobileSimulatorDevice[]>
  boot(input: unknown): Promise<boolean>
  shutdown(input: unknown): Promise<boolean>
  screenshot(input: unknown): Promise<Uint8Array<ArrayBuffer>>
  appearance(input: unknown): Promise<boolean>
  input(input: unknown): Promise<boolean>
  openSimulator(input: unknown): Promise<boolean>
  release(input: unknown): Promise<boolean>
  stopAll(): Promise<void>
}

function pngBytes(stdout: Buffer): Uint8Array<ArrayBuffer> {
  if (stdout.length < PNG_SIGNATURE.length || !stdout.subarray(0, 8).equals(PNG_SIGNATURE))
    throw new MobileSimulatorFailure('failed', 'screenshot was not a PNG')

  return new Uint8Array(stdout)
}

async function wrap<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    if (error instanceof MobileSimulatorFailure) throw error
    throw new MobileSimulatorFailure('failed')
  }
}

export function createMobileSimulator(
  options: MobileSimulatorOptions = {},
): MobileSimulatorService {
  const locate = options.locate ?? (() => locateTools(options))
  const run = options.runner ?? runCommand
  const registry = options.registry ?? new ProcessRegistry()
  const execOptions = options.execOptions
  const platform = options.platform ?? process.platform
  const bootedByUs = new Set<string>()

  const exec: Runner = (spec: CommandSpec, extra?: ExecOptions) =>
    run(spec, { ...execOptions, ...extra })

  const requireIos = (tools: ResolvedTools): string => {
    if (tools.diagnosis.ios === 'unsupported-platform')
      throw new MobileSimulatorFailure('unsupported-platform')
    if (tools.diagnosis.ios !== 'ready' || !tools.xcrun)
      throw new MobileSimulatorFailure('xcode-missing')

    return tools.xcrun
  }

  const requireAdb = (tools: ResolvedTools): string => {
    if (!tools.adb) throw new MobileSimulatorFailure('sdk-missing')

    return tools.adb
  }

  const requireEmulator = (tools: ResolvedTools): string => {
    if (tools.diagnosis.android !== 'ready' || !tools.emulator)
      throw new MobileSimulatorFailure(
        tools.diagnosis.android === 'emulator-missing' ? 'emulator-missing' : 'sdk-missing',
      )

    return tools.emulator
  }

  const unsupportedTarget = (): never => {
    throw new MobileSimulatorFailure('unsupported')
  }

  return {
    diagnose: () => wrap(async () => publicDiagnosis(await locate())),

    list: () => wrap(async () => listDevices(await locate(), exec)),

    boot: (input) =>
      wrap(async () => {
        const record = requireRecord(input)
        const target = parseDeviceId(record.deviceId)
        const ownerId = requireOwnerId(record.ownerId)

        if (target.platform === 'ios') {
          if (bootedByUs.has(target.value)) return true
          const tools = await locate()
          const xcrun = requireIos(tools)

          await requireKnownDevice(tools, exec, target.id)
          await exec(bootIosCommand(xcrun, target.value))
          bootedByUs.add(target.value)

          return true
        }
        if (target.platform === 'avd') {
          const tools = await locate()
          const emulator = requireEmulator(tools)

          await requireKnownDevice(tools, exec, target.id)

          return registry.start(startAvdCommand(emulator, target.value), {
            ownerId,
            key: `avd:${target.value}`,
          })
        }

        return unsupportedTarget()
      }),

    shutdown: (input) =>
      wrap(async () => {
        const record = requireRecord(input)
        const target = parseDeviceId(record.deviceId)

        if (target.platform === 'ios') {
          const tools = await locate()
          const xcrun = requireIos(tools)

          if (!bootedByUs.has(target.value)) {
            await requireKnownDevice(tools, exec, target.id)

            return false
          }
          await exec(shutdownIosCommand(xcrun, target.value))
          bootedByUs.delete(target.value)

          return true
        }
        if (target.platform === 'avd') {
          const key = `avd:${target.value}`

          if (registry.hasKey(key)) return registry.stopKey(key)
          const tools = await locate()

          requireEmulator(tools)
          await requireKnownDevice(tools, exec, target.id)

          return false
        }

        return unsupportedTarget()
      }),

    screenshot: (input) =>
      wrap(async () => {
        const record = requireRecord(input)
        const target = parseDeviceId(record.deviceId)

        if (target.platform === 'ios') {
          const tools = await locate()
          const xcrun = requireIos(tools)

          await requireKnownDevice(tools, exec, target.id)
          const result = await exec(iosScreenshotCommand(xcrun, target.value))

          return pngBytes(result.stdout)
        }
        if (target.platform === 'android') {
          const tools = await locate()
          const adb = requireAdb(tools)

          await requireKnownDevice(tools, exec, target.id)
          const result = await exec(androidScreenshotCommand(adb, target.value))

          return pngBytes(result.stdout)
        }

        return unsupportedTarget()
      }),

    appearance: (input) =>
      wrap(async () => {
        const record = requireRecord(input)
        const target = parseDeviceId(record.deviceId)
        const appearance: MobileSimulatorAppearance = requireAppearance(record.appearance)

        if (target.platform === 'ios') {
          const tools = await locate()
          const xcrun = requireIos(tools)

          await requireKnownDevice(tools, exec, target.id)
          await exec(iosAppearanceCommand(xcrun, target.value, appearance))

          return true
        }
        if (target.platform === 'android') {
          const tools = await locate()
          const adb = requireAdb(tools)

          await requireKnownDevice(tools, exec, target.id)
          await exec(androidAppearanceCommand(adb, target.value, appearance))

          return true
        }

        return unsupportedTarget()
      }),

    input: (input) =>
      wrap(async () => {
        const record = requireRecord(input)
        const target = parseDeviceId(record.deviceId)
        const gesture: MobileSimulatorInput = requireInput(record.input)

        if (target.platform !== 'android') throw new MobileSimulatorFailure('unsupported')
        const tools = await locate()
        const adb = requireAdb(tools)

        await requireKnownDevice(tools, exec, target.id)
        for (const spec of androidInputCommands(adb, target.value, gesture)) await exec(spec)

        return true
      }),

    openSimulator: (input) =>
      wrap(async () => {
        const record = requireRecord(input)
        const target = parseDeviceId(record.deviceId)

        if (target.platform !== 'ios') throw new MobileSimulatorFailure('unsupported')
        if (platform !== 'darwin') throw new MobileSimulatorFailure('unsupported-platform')
        const tools = await locate()

        requireIos(tools)
        await requireKnownDevice(tools, exec, target.id)
        await exec(openSimulatorCommand(target.value))

        return true
      }),

    release: (input) =>
      wrap(async () => {
        const record = requireRecord(input)
        const ownerId = requireOwnerId(record.ownerId)

        return (await registry.release(ownerId)) > 0
      }),

    stopAll: async () => {
      await registry.stopAll()
    },
  }
}
