import { BRAND_NAME } from './brand.ts'

export const SHARING_STOPPED = 'mac_sharing_stopped'
export const SCREEN_RECORDING_REQUIRED = 'mac_screen_recording_required'
export const PILOT_SCREEN_RECORDING_REQUIRED = 'mac_pilot_screen_recording_required'
export const ACCESSIBILITY_REQUIRED = 'mac_accessibility_required'

export function desktopPermissionText(
  code: string | undefined,
  t: (text: string, vars?: Record<string, string | number>) => string,
): string | undefined {
  if (code === SHARING_STOPPED)
    return t(
      'Screen sharing was stopped on this Mac. Wait two minutes before opening the screen again.',
    )

  if (code === SCREEN_RECORDING_REQUIRED || code === PILOT_SCREEN_RECORDING_REQUIRED)
    return t(
      'On the Mac hosting the desktop, allow Screen Recording for {app} in System Settings > Privacy & Security, then try again. Reopen the app only if macOS asks.',
      { app: code === PILOT_SCREEN_RECORDING_REQUIRED ? 'Mexerica Piloto Privado' : BRAND_NAME },
    )

  if (code === ACCESSIBILITY_REQUIRED)
    return t(
      'On the Mac hosting the desktop: System Settings > Privacy & Security > Accessibility. Allow {app} and try again.',
      { app: BRAND_NAME },
    )
}
