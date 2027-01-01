import { t } from '../../i18n'
import { viewerItem } from '../../components/agent/panel/viewerItems'

import { useBroadcastModeEnabled } from './broadcastStore'
import { isPrivateMediaRevealed, usePrivateMediaVersion } from './privateMediaStore'

import type { LightboxImage, ViewerItem } from '../../components/agent/panel/viewerItems'

/** The viewer's list, without the file names of the pictures that are still covered. */
export function useViewerItems(images: readonly LightboxImage[]): ViewerItem[] {
  const on = useBroadcastModeEnabled()

  usePrivateMediaVersion()

  return images.map((image) => {
    const item = viewerItem(image)

    if (!on || item.kind === 'audio' || isPrivateMediaRevealed(item.key)) return item

    return { ...item, shownName: t('Image') }
  })
}
