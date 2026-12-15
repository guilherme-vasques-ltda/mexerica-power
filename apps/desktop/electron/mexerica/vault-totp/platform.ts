// Where a login's one-time code may be set up and kept (MEP-804): only where the OS keeps the
// setup window out of every screen capture, and the packaged app has a real credential store.
//
// Electron's setContentProtection is the only capture exclusion the app has. On Windows 10 2004
// (build 19041) and later it sets WDA_EXCLUDEFROMCAPTURE, which removes the window from every
// capture API. On macOS it sets NSWindowSharingNone, which ScreenCaptureKit no longer honors
// since macOS 15, so other apps can record the window; on Linux it does nothing. Those stay
// closed until a guarantee exists, and the Vault says codes cannot be kept on this computer.
import { release } from 'node:os'

import { secureStorageEnabled } from '../../auth/token-store.ts'

/** Windows 10 2004, the first build where content protection means WDA_EXCLUDEFROMCAPTURE. */
export const MIN_WINDOWS_BUILD = 19041

/** Whether the setup window is kept out of screen capture on `platform` at OS `version`. */
export function captureExcluded(platform: NodeJS.Platform, version: string): boolean {
  if (platform !== 'win32') return false
  const build = Number(version.split('.')[2])

  return Number.isSafeInteger(build) && build >= MIN_WINDOWS_BUILD
}

/** Whether this app may set up and keep one-time codes now. */
export const totpSupported = (
  platform: NodeJS.Platform = process.platform,
  version: string = release(),
): boolean => captureExcluded(platform, version) && secureStorageEnabled(platform)
