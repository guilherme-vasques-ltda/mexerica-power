// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { capturePng, requireAdb, requireEmulator, requireIos } from './capture.ts'
import {
  androidAppearanceCommand,
  androidInputCommands,
  bootIosCommand,
  iosAppearanceCommand,
  openSimulatorCommand,
  runCommand,
  shutdownIosCommand,
  startAvdCommand,
} from './commands.ts'
import { listDevices, requireKnownDevice } from './devices.ts'
import { MobileSimulatorFailure } from './errors.ts'
import { createSimulatorRuntime, ownerOf, sameOwner } from './runtime.ts'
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
} from '../../../../shared/mexerica/mobile-simulator.ts'
import type { ExecOptions, Runner } from './commands.ts'
import type { ProcessRegistry as Registry } from './processes.ts'
import type { MobileSimulatorContext } from './runtime.ts'
import type { ResolvedTools, ToolDiscoveryOptions } from './tools.ts'

export type { MobileSimulatorContext } from './runtime.ts'

export type MobileSimulatorOptions = ToolDiscoveryOptions & {
  locate?: () => Promise<ResolvedTools>
  runner?: Runner
  registry?: Registry
  execOptions?: ExecOptions
}

export type MobileSimulatorService = {
  diagnose(): Promise<MobileSimulatorDiagnosis>
  list(): Promise<MobileSimulatorDevice[]>
  boot(input: unknown, context?: MobileSimulatorContext): Promise<boolean>
  shutdown(input: unknown, context?: MobileSimulatorContext): Promise<boolean>
  screenshot(input: unknown): Promise<Uint8Array<ArrayBuffer>>
  appearance(input: unknown): Promise<boolean>
  input(input: unknown): Promise<boolean>
  openSimulator(input: unknown): Promise<boolean>
  release(input: unknown, context?: MobileSimulatorContext): Promise<boolean>
  releaseAccount(account: string): Promise<boolean>
  stopAll(): Promise<void>
}

function asFailure(error: unknown): MobileSimulatorFailure {
  return error instanceof MobileSimulatorFailure ? error : new MobileSimulatorFailure('failed')
}

async function wrap<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    throw asFailure(error)
  }
}

export function createMobileSimulator(
  options: MobileSimulatorOptions = {},
): MobileSimulatorService {
  const locate = options.locate ?? (() => locateTools(options))
  const platform = options.platform ?? process.platform
  const runtime = createSimulatorRuntime({
    run: options.runner ?? runCommand,
    registry: options.registry,
    execOptions: options.execOptions,
  })
  const { exec, registry, withBootSlot } = runtime

  const unsupportedTarget = (): never => {
    throw new MobileSimulatorFailure('unsupported')
  }

  const service: MobileSimulatorService = {
    diagnose: () => wrap(async () => publicDiagnosis(await locate())),

    list: () => wrap(async () => listDevices(await locate(), exec)),

    boot: (input, context) =>
      wrap(async () => {
        const record = requireRecord(input)
        const target = parseDeviceId(record.deviceId)
        const ownerId = requireOwnerId(record.ownerId)
        const owner = ownerOf(ownerId, context)

        if (target.platform === 'ios') {
          if (runtime.hasIos(target.value)) return true

          return withBootSlot(owner, async (pending) => {
            const tools = await locate()
            const xcrun = requireIos(tools)

            await requireKnownDevice(tools, exec, target.id)
            if (pending.cancelled) return false
            await exec(bootIosCommand(xcrun, target.value))
            if (pending.cancelled) {
              try {
                await exec(shutdownIosCommand(xcrun, target.value))
              } catch {
                runtime.bootedIos.set(target.value, { owner, xcrun })
              }

              return false
            }
            runtime.bootedIos.set(target.value, { owner, xcrun })

            return true
          })
        }
        if (target.platform === 'avd') {
          const key = `avd:${target.value}`

          if (registry.hasKey(key)) return false

          return withBootSlot(owner, async (pending) => {
            const tools = await locate()
            const emulator = requireEmulator(tools)

            await requireKnownDevice(tools, exec, target.id)
            if (pending.cancelled) return false
            if (!runtime.canSpawn()) throw new MobileSimulatorFailure('failed')
            const started = registry.start(startAvdCommand(emulator, target.value), {
              ownerId: owner.ownerId,
              teamId: owner.teamId,
              account: owner.account,
              key,
            })

            if (!started) return false
            if (pending.cancelled) {
              await registry.stopKey(key, owner)

              return false
            }

            return true
          })
        }

        return unsupportedTarget()
      }),

    shutdown: (input, context) =>
      wrap(async () => {
        const record = requireRecord(input)
        const target = parseDeviceId(record.deviceId)
        const ownerId = requireOwnerId(record.ownerId)
        const owner = ownerOf(ownerId, context)

        if (target.platform === 'ios') {
          const tools = await locate()
          const xcrun = requireIos(tools)
          const booted = runtime.iosRecord(target.value)

          if (!booted || !sameOwner(booted.owner, owner)) {
            await requireKnownDevice(tools, exec, target.id)

            return false
          }
          await exec(shutdownIosCommand(xcrun, target.value))
          runtime.bootedIos.delete(target.value)

          return true
        }
        if (target.platform === 'avd') {
          const key = `avd:${target.value}`

          if (registry.hasKey(key)) return registry.stopKey(key, owner)
          const tools = await locate()

          requireEmulator(tools)
          await requireKnownDevice(tools, exec, target.id)

          return false
        }

        return unsupportedTarget()
      }),

    screenshot: (input) => {
      try {
        const record = requireRecord(input)
        const target = parseDeviceId(record.deviceId)

        return runtime.screenshot(target.id, () =>
          wrap(async () => capturePng(target, await locate(), exec)),
        )
      } catch (error) {
        return Promise.reject(asFailure(error))
      }
    },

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

    release: (input, context) =>
      wrap(async () => {
        const record = requireRecord(input)
        const ownerId = requireOwnerId(record.ownerId)

        return runtime.releaseOwner(ownerOf(ownerId, context))
      }),

    releaseAccount: (account) => wrap(() => runtime.releaseAccount(account)),

    stopAll: () => runtime.stopAll(),
  }

  return service
}
