import {
  ArrowRight,
  ExternalLink,
  RotateCw,
  SquareDashedMousePointer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'

import { MenuItem } from '../../components/ui/menu'
import { t } from '../../i18n'
import { toggleBrowserAudio } from '../browser-audio/store'
import { useBrowserAudio } from '../browser-audio/use-browser-audio'

import { openInExternalBrowser } from './openInExternalBrowser'

import type { WebviewTag } from 'electron'
import type { RefObject } from 'react'

/** What a narrow toolbar moves into its menu. */
export function OverflowItems({
  tabId,
  viewRef,
  ready,
  canGoForward,
  comment,
  reload,
}: {
  tabId: string
  viewRef: RefObject<WebviewTag | null>
  ready: boolean
  canGoForward: boolean
  /** Absent where the page cannot be commented on. */
  comment?: { disabled: boolean; toggle: () => void }
  /** Present when the toolbar has no room for its Reload button. */
  reload?: { loading: boolean }
}) {
  const { muted } = useBrowserAudio(tabId)
  const Sound = muted ? VolumeX : Volume2

  return (
    <>
      <MenuItem
        icon={<ArrowRight className="h-3.5 w-3.5" />}
        disabled={!canGoForward}
        onClick={() => viewRef.current?.goForward()}
      >
        {t('Forward')}
      </MenuItem>
      {reload && (
        <MenuItem
          icon={
            reload.loading ? <X className="h-3.5 w-3.5" /> : <RotateCw className="h-3.5 w-3.5" />
          }
          disabled={!ready}
          onClick={() => (reload.loading ? viewRef.current?.stop() : viewRef.current?.reload())}
        >
          {reload.loading ? t('Stop loading') : t('Reload page')}
        </MenuItem>
      )}
      {comment && (
        <MenuItem
          icon={<SquareDashedMousePointer className="h-3.5 w-3.5" />}
          disabled={comment.disabled}
          onClick={comment.toggle}
        >
          {t('Comment on the page')}
        </MenuItem>
      )}
      <MenuItem icon={<Sound className="h-3.5 w-3.5" />} onClick={() => toggleBrowserAudio(tabId)}>
        {muted ? t('Unmute tab') : t('Mute tab')}
      </MenuItem>
      <MenuItem
        icon={<ExternalLink className="h-3.5 w-3.5" />}
        disabled={!ready}
        onClick={() => openInExternalBrowser(viewRef)}
      >
        {t('Open in external browser')}
      </MenuItem>
    </>
  )
}
