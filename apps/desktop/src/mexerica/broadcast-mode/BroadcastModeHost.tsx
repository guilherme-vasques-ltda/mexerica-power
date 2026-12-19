import { EyeOff } from 'lucide-react'
import { useEffect } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import broadcastCss from './broadcast.css?raw'
import { maskBroadcastText } from './broadcastMask'
import { setBroadcastMode, toggleBroadcastMode, useBroadcastModeEnabled } from './broadcastStore'

/**
 * Mounted once at app root beside EngineUpdateNotice.
 * Activates visual privacy masking when Broadcast Mode is enabled, listens for
 * the app shortcut, and renders a calm floating status indicator pill.
 */
export function BroadcastModeHost() {
  const enabled = useBroadcastModeEnabled()

  useEffect(() => {
    const off = window.api?.onAppShortcut?.((action) => {
      if (action === 'toggle-broadcast-mode') toggleBroadcastMode()
    })

    return () => off?.()
  }, [])

  useEffect(() => {
    if (!enabled) return

    return maskBroadcastText(document, { cssText: broadcastCss })
  }, [enabled])

  if (!enabled) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 z-floating flex -translate-x-1/2 items-center gap-2 rounded-full border border-line-control bg-surface-raised py-1 pl-3 pr-1.5 text-[12px] font-medium text-primary shadow-[var(--surface-shadow)] transition-opacity motion-reduce:transition-none"
    >
      <EyeOff className="h-3.5 w-3.5 shrink-0 text-tertiary" aria-hidden="true" />
      <span>{t('Broadcast mode on')}</span>
      <Button
        variant="ghost"
        size="xs"
        className="rounded-full"
        onClick={() => setBroadcastMode(false)}
      >
        {t('Turn off')}
      </Button>
    </div>
  )
}
