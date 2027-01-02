// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { androidListCommand, avdListCommand, iosListCommand } from './commands.ts'
import { MobileSimulatorFailure } from './errors.ts'
import { parseAdbDevices, parseAvdNames, parseSimctlDevices, toDevices } from './parse.ts'

import type { Runner } from './commands.ts'
import type { ResolvedTools } from './tools.ts'
import type { MobileSimulatorDevice } from '../../../../shared/mexerica/mobile-simulator.ts'

export async function listDevices(
  tools: ResolvedTools,
  exec: Runner,
): Promise<MobileSimulatorDevice[]> {
  // One command at a time: the module keeps a global cap of four child processes.
  const ios =
    tools.diagnosis.ios === 'ready' && tools.xcrun
      ? parseSimctlDevices((await exec(iosListCommand(tools.xcrun))).stdout.toString('utf8'))
      : []
  const android = tools.adb
    ? parseAdbDevices((await exec(androidListCommand(tools.adb))).stdout.toString('utf8'))
    : []
  const avds = tools.emulator
    ? parseAvdNames((await exec(avdListCommand(tools.emulator))).stdout.toString('utf8'))
    : []

  return toDevices({ ios, android, avds })
}

export async function requireKnownDevice(
  tools: ResolvedTools,
  exec: Runner,
  id: string,
): Promise<void> {
  const devices = await listDevices(tools, exec)

  if (!devices.some((device) => device.id === id))
    throw new MobileSimulatorFailure('device-not-found')
}
