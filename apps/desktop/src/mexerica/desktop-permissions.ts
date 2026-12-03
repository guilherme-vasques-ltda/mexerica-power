import { BRAND_NAME } from './brand.ts'

export const SCREEN_RECORDING_REQUIRED = 'mac_screen_recording_required'
export const ACCESSIBILITY_REQUIRED = 'mac_accessibility_required'

export function desktopPermissionText(
  code: string | undefined,
  t: (text: string, vars?: Record<string, string | number>) => string,
): string | undefined {
  if (code === SCREEN_RECORDING_REQUIRED)
    return t(
      'On the Mac hosting the desktop: System Settings > Privacy & Security > Screen Recording. Allow {app} and reopen the app.',
      { app: BRAND_NAME },
    )

  if (code === ACCESSIBILITY_REQUIRED)
    return t(
      'On the Mac hosting the desktop: System Settings > Privacy & Security > Accessibility. Allow {app} and try again.',
      { app: BRAND_NAME },
    )
}
