// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { androidScreenshotCommand, iosScreenshotCommand } from './commands.ts'
import { requireKnownDevice } from './devices.ts'
import { MobileSimulatorFailure } from './errors.ts'

import type { Runner } from './commands.ts'
import type { ResolvedTools } from './tools.ts'
import type { ParsedDeviceId } from './validate.ts'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export function requireIos(tools: ResolvedTools): string {
  if (tools.diagnosis.ios === 'unsupported-platform')
    throw new MobileSimulatorFailure('unsupported-platform')
  if (tools.diagnosis.ios !== 'ready' || !tools.xcrun)
    throw new MobileSimulatorFailure('xcode-missing')

  return tools.xcrun
}

export function requireAdb(tools: ResolvedTools): string {
  if (!tools.adb) throw new MobileSimulatorFailure('sdk-missing')

  return tools.adb
}

export function requireEmulator(tools: ResolvedTools): string {
  if (tools.diagnosis.android !== 'ready' || !tools.emulator)
    throw new MobileSimulatorFailure(
      tools.diagnosis.android === 'emulator-missing' ? 'emulator-missing' : 'sdk-missing',
    )

  return tools.emulator
}

function pngBytes(stdout: Buffer): Uint8Array<ArrayBuffer> {
  if (stdout.length < PNG_SIGNATURE.length || !stdout.subarray(0, 8).equals(PNG_SIGNATURE))
    throw new MobileSimulatorFailure('failed', 'screenshot was not a PNG')

  return new Uint8Array(stdout)
}

export async function capturePng(
  target: ParsedDeviceId,
  tools: ResolvedTools,
  exec: Runner,
): Promise<Uint8Array<ArrayBuffer>> {
  if (target.platform === 'ios') {
    await requireKnownDevice(tools, exec, target.id)
    const result = await exec(iosScreenshotCommand(requireIos(tools), target.value))

    return pngBytes(result.stdout)
  }
  if (target.platform === 'android') {
    await requireKnownDevice(tools, exec, target.id)
    const result = await exec(androidScreenshotCommand(requireAdb(tools), target.value))

    return pngBytes(result.stdout)
  }
  throw new MobileSimulatorFailure('unsupported')
}
