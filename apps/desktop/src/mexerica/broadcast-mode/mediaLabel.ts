import { createContext } from 'react'

import { t } from '../../i18n'

export type MediaKind = 'image' | 'video' | 'document' | 'preview'

/** Which of several items on screen this one is, counted from one. */
export const PrivateMediaPosition = createContext<number | undefined>(undefined)

/** Says the type and the place in a list, never the name of the file. */
export function mediaLabel(kind: MediaKind, shown: boolean, position?: number) {
  const labels = {
    image: () => (shown ? t('Hide image') : t('Show image')),
    video: () => (shown ? t('Hide video') : t('Show video')),
    document: () => (shown ? t('Hide document') : t('Show document')),
    preview: () => (shown ? t('Hide preview') : t('Show preview')),
  }
  const label = labels[kind]()

  return position ? `${label} · ${position}` : label
}
