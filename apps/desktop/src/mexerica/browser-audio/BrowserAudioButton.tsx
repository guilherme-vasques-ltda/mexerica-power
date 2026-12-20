import clsx from 'clsx'
import { Volume2, VolumeX } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { toggleBrowserAudio } from './store'
import { useBrowserAudio } from './use-browser-audio'

export function BrowserAudioButton({
  tabId,
  trailingCount,
}: {
  tabId: string
  trailingCount?: number
}) {
  const { audible, muted } = useBrowserAudio(tabId)
  const compact = trailingCount !== undefined

  if (compact && !audible && !muted) return null
  const Icon = muted ? VolumeX : Volume2

  return (
    <IconButton
      className={clsx(
        compact && 'titlebar-no-drag absolute top-1/2 z-10 -translate-y-1/2',
        compact && ['end-1', 'end-6', 'end-11'][trailingCount],
      )}
      size={compact ? 'sm' : 'md'}
      icon={<Icon aria-hidden="true" />}
      label={muted ? t('Unmute tab') : t('Mute tab')}
      aria-label={t('Mute tab')}
      aria-pressed={muted}
      onClick={() => toggleBrowserAudio(tabId)}
    />
  )
}
