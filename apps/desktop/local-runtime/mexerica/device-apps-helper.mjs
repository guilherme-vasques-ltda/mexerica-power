// How prepare.mjs builds the device-apps helper (device-apps-helper.swift) for one Mac target, with
// the Calendar and Reminders write rules and the Contacts search it shares with the iPhone app, and
// the Notes rules only the Mac uses (MexericaDeviceAppsRules.swift).
// macOS 14 is the first with EventKit's full-access API; Desktop answers `unsupported` below it.
import { join } from 'node:path'

export const DEVICE_APPS_HELPER = 'device-apps-helper'

export const deviceAppsHelperArgs = (desktopDir, arch, out) => [
  'swiftc',
  '-O',
  '-parse-as-library',
  '-target',
  `${arch}-apple-macosx14.0`,
  join(desktopDir, 'local-runtime', 'mexerica', 'device-apps-helper.swift'),
  join(
    desktopDir,
    '..',
    'ios',
    'nuphos-ios',
    'Mexerica',
    'DeviceApps',
    'MexericaDeviceAppsRules.swift',
  ),
  '-o',
  join(out, DEVICE_APPS_HELPER),
]
