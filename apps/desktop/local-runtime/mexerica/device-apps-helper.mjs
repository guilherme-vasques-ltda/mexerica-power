// How prepare.mjs builds the device-apps helper (device-apps-helper.swift, with the write checks in
// device-apps-rules.swift) for one Mac target.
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
  join(desktopDir, 'local-runtime', 'mexerica', 'device-apps-rules.swift'),
  '-o',
  join(out, DEVICE_APPS_HELPER),
]
