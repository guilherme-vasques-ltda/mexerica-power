import { Volume2, VolumeX } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { toggleBrowserAudio } from './store'

export function BrowserAudioButton({
  tabId,
  muted,
  compact,
  className,
}: {
  tabId: string
  muted: boolean
  compact?: boolean
  className?: string
}) {
  const Icon = muted ? VolumeX : Volume2

  return (
    <IconButton
      className={className}
      size={compact ? 'sm' : 'md'}
      icon={<Icon aria-hidden="true" />}
      label={muted ? t('Unmute tab') : t('Mute tab')}
      aria-label={t('Mute tab')}
      aria-pressed={muted}
      onClick={() => toggleBrowserAudio(tabId)}
    />
  )
}
