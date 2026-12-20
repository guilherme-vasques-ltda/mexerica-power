// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { androidListCommand, avdListCommand, iosListCommand } from './commands.ts'
import { MobileSimulatorFailure } from './errors.ts'
import { parseAdbDevices, parseAvdNames, parseSimctlDevices, toDevices } from './parse.ts'

import type { Runner } from './commands.ts'
import type { ResolvedTools } from './tools.ts'
import type { MobileSimulatorDevice } from '../../../../src/mexerica/mobile-simulator/contract.ts'

export async function listDevices(
  tools: ResolvedTools,
  exec: Runner,
): Promise<MobileSimulatorDevice[]> {
  const [ios, android, avds] = await Promise.all([
    tools.diagnosis.ios === 'ready' && tools.xcrun
      ? exec(iosListCommand(tools.xcrun)).then((result) =>
          parseSimctlDevices(result.stdout.toString('utf8')),
        )
      : Promise.resolve([]),
    tools.adb
      ? exec(androidListCommand(tools.adb)).then((result) =>
          parseAdbDevices(result.stdout.toString('utf8')),
        )
      : Promise.resolve([]),
    tools.emulator
      ? exec(avdListCommand(tools.emulator)).then((result) =>
          parseAvdNames(result.stdout.toString('utf8')),
        )
      : Promise.resolve([]),
  ])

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
