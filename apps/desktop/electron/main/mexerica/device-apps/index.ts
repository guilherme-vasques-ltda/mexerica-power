import { release } from 'node:os'

import { runtimeOverridePath } from '../../../mexerica/cli-host-paths.ts'

import { runHelper } from './helper.ts'
import { DeviceAppsStream } from './stream.ts'

import type { DeviceAppsDeps } from './stream.ts'
import type { SocketLike } from '../../local-runtime/tunnel-client.ts'

export const HELPER_NAME = 'device-apps-helper'
/** Darwin 23 is macOS 14, the first with EventKit's full-access API the helper is built for. */
const MIN_DARWIN = 23

export type DeviceAppsPlatform = { platform: NodeJS.Platform; darwinMajor: number }

const currentPlatform = (): DeviceAppsPlatform => ({
  platform: process.platform,
  darwinMajor: Number.parseInt(release().split('.')[0] ?? '0', 10),
})

export function unsupportedReason({ platform, darwinMajor }: DeviceAppsPlatform) {
  if (platform !== 'darwin') return 'device apps are only available on a Mac'
  if (darwinMajor < MIN_DARWIN) return 'device apps need macOS 14 or later'
}

/** Refuses a custom runtime bundle that points into another installation, as every helper does. */
export const helperPath = (bundleRoot: string) => runtimeOverridePath(bundleRoot, HELPER_NAME)

/**
 * The tunnel's `deviceApps` stream on every computer: a Mac runs the bundled helper, any other
 * system answers `unsupported`. `request_access` is not reachable from here.
 */
export function deviceAppsStreams(
  bundleRoot: string,
  platform: () => DeviceAppsPlatform = currentPlatform,
  run: DeviceAppsDeps['run'] = async (request) => runHelper(helperPath(bundleRoot), request),
) {
  return {
    connectDeviceApps: (): SocketLike =>
      new DeviceAppsStream({ unsupported: () => unsupportedReason(platform()), run }),
  }
}

const ACCESS_APPS = ['calendar', 'reminders', 'contacts', 'notes'] as const

export type AccessApp = (typeof ACCESS_APPS)[number]

/**
 * Raises macOS's own permission prompt for one app, for Desktop's settings screen only; a bot's
 * call never reaches it. Answers the app's status after the person chose.
 */
export async function requestDeviceAppAccess(
  bundleRoot: string,
  app: AccessApp,
  platform: () => DeviceAppsPlatform = currentPlatform,
  run: DeviceAppsDeps['run'] = async (request) =>
    runHelper(helperPath(bundleRoot), request, 300_000),
): Promise<string> {
  if (!ACCESS_APPS.includes(app) || unsupportedReason(platform())) return 'unsupported'
  const answer = (await run({ app, op: 'request_access', args: {} })) as {
    ok?: boolean
    data?: { status?: unknown }
  }

  return answer.ok === true && typeof answer.data?.status === 'string'
    ? answer.data.status
    : 'unsupported'
}
