import { release } from 'node:os'
import path from 'node:path'

import { isSystemStatus } from '../../../../src/mexerica/device-apps/contract.ts'
import { runtimeOverridePath } from '../../../mexerica/cli-host-paths.ts'
import { analyzeDisk } from '../disk-space/index.ts'

import { destinationsOf, destinationStore, runWithReleased } from './destinations.ts'
import { runHelper } from './helper.ts'
import { DeviceAppsStream } from './stream.ts'
import { createWriteLedger, fileStore } from './writes.ts'

import type { DestinationStore, Released } from './destinations.ts'
import type { DeviceAppsDeps } from './stream.ts'
import type { WriteLedger } from './writes.ts'
import type {
  DeviceAppSystemStatus,
  DeviceDestinationApp,
  DeviceDestinations,
} from '../../../../src/mexerica/device-apps/contract.ts'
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

const WRITES_FILE = 'mexerica-device-app-writes.json'
let fileLedger: Promise<WriteLedger> | undefined

/** The writes this computer ran, one ledger for the process in Desktop's data folder. */
const savedWrites: WriteLedger = {
  run: async (...call) => {
    fileLedger ??= import('electron').then(({ app }) =>
      createWriteLedger(fileStore(path.join(app.getPath('userData'), WRITES_FILE))),
    )

    return (await fileLedger).run(...call)
  },
}

const DESTINATIONS_FILE = 'mexerica-device-app-destinations.json'
let destinationFile: Promise<DestinationStore> | undefined

/** The calendars and lists the person released on this Mac, in Desktop's data folder too. */
function savedDestinations(): Promise<DestinationStore> {
  destinationFile ??= import('electron').then(({ app }) =>
    destinationStore(path.join(app.getPath('userData'), DESTINATIONS_FILE)),
  )

  return destinationFile
}

const savedReleased = async (): Promise<Released> => (await savedDestinations()).read()

/**
 * The tunnel's `deviceApps` stream on every computer: a Mac runs the bundled helper, any other
 * system answers `unsupported`. `request_access` and `list_destinations` are not reachable from
 * here; a Calendar or Reminders call carries what the person released on this Mac.
 */
export function deviceAppsStreams(
  bundleRoot: string,
  platform: () => DeviceAppsPlatform = currentPlatform,
  run: DeviceAppsDeps['run'] = async (request) => {
    if (request.app === 'storage')
      return { ok: true, data: await analyzeDisk(request.args.scan as number | undefined) }
    const released = await savedReleased()

    return runWithReleased(
      request,
      () => released,
      async (asked) => runHelper(helperPath(bundleRoot), asked),
    )
  },
  writes: WriteLedger = savedWrites,
) {
  knownBundleRoot = bundleRoot

  return {
    connectDeviceApps: (): SocketLike =>
      new DeviceAppsStream({ unsupported: () => unsupportedReason(platform()), run, writes }),
  }
}

let knownBundleRoot: string | null = null

/** Where the runtime bundle with the helper is, once the local runtime started its streams. */
export const deviceAppsBundleRoot = () => knownBundleRoot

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

/**
 * What macOS says about each app for Desktop's settings screen, read without asking: no prompt
 * ever comes from here. Null on any other system or a Mac too old for device apps.
 */
export async function readDeviceAppsAccess(
  bundleRoot: string,
  platform: () => DeviceAppsPlatform = currentPlatform,
  run: DeviceAppsDeps['run'] = async (request) => runHelper(helperPath(bundleRoot), request),
): Promise<Partial<Record<AccessApp, DeviceAppSystemStatus>> | null> {
  if (unsupportedReason(platform())) return null
  const answer = (await run({ app: 'all', op: 'status', args: {} }).catch(() => null)) as {
    ok?: boolean
    data?: { apps?: Record<string, unknown> }
  } | null
  const apps = answer?.ok === true ? answer.data?.apps : undefined

  if (!apps || typeof apps !== 'object' || Array.isArray(apps))
    throw new Error('Device app status unavailable')

  const out: Partial<Record<AccessApp, DeviceAppSystemStatus>> = {}

  for (const app of ACCESS_APPS) {
    const status = apps[app]

    if (isSystemStatus(status)) out[app] = status
  }

  return out
}

/**
 * This Mac's writable calendars or lists for Desktop's settings screen, each marked by whether the
 * person released it, read without asking: no prompt ever comes from here. Null on any other
 * system or a Mac too old for device apps.
 */
export async function readDeviceAppDestinations(
  bundleRoot: string,
  app: DeviceDestinationApp,
  platform: () => DeviceAppsPlatform = currentPlatform,
  run: DeviceAppsDeps['run'] = async (request) => runHelper(helperPath(bundleRoot), request),
  released: () => Promise<Released> = savedReleased,
): Promise<DeviceDestinations | null> {
  if (unsupportedReason(platform())) return null
  const answer = await run({ app, op: 'list_destinations', args: {} }).catch(() => null)

  return destinationsOf(answer, (await released())[app])
}

/** Releases calendars or lists to Bots' writes, or takes them back; false when it was not saved. */
export async function releaseDeviceAppDestinations(
  app: DeviceDestinationApp,
  targets: string[],
  on: boolean,
  store: () => Promise<DestinationStore> = savedDestinations,
): Promise<boolean> {
  try {
    ;(await store()).set(app, targets, on)

    return true
  } catch {
    return false
  }
}
