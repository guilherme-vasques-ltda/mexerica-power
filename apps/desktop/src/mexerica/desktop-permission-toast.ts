import { parseAtlasError } from '../api/errors'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import { isMac } from '../lib/platform'

import { desktopPermissionText, SCREEN_RECORDING_REQUIRED } from './desktop-permissions'

export function showDesktopOpenError(error: unknown): void {
  const action =
    isMac && parseAtlasError(error).code === SCREEN_RECORDING_REQUIRED
      ? {
          label: t('Open System Settings on this Mac'),
          onClick: () =>
            void window.api.appOpenScreenRecordingSettings().catch((error: unknown) =>
              toast.apiError(t('Could not open System Settings'), error, {
                fallback: desktopPermissionText(SCREEN_RECORDING_REQUIRED, t),
              }),
            ),
        }
      : undefined

  toast.apiError(t('Could not open the desktop'), error, { action })
}
