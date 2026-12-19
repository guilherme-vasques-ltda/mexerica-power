// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Loader2, Square, X } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { formatElapsed } from '../../components/agent/panel/voiceDictation'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import {
  cancelDictationSession,
  getDictationSessionSnapshot,
  stopDictationSession,
  subscribeDictationSession,
} from './dictationSession'

/**
 * Floating pill shown at the top of the window while voice dictation is active
 * in a conversation whose composer is not currently visible on screen.
 */
export function GlobalVoiceInputIndicator() {
  const snapshot = useSyncExternalStore(
    subscribeDictationSession,
    getDictationSessionSnapshot,
    getDictationSessionSnapshot,
  )

  if (snapshot.phase === 'idle' || !snapshot.target || snapshot.presented) return null

  const { target, phase, elapsedMs } = snapshot
  const recording = phase === 'recording'

  return (
    <div className="pointer-events-none fixed left-1/2 top-3 z-floating -translate-x-1/2">
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-auto flex items-center gap-2 rounded-full border border-line-control bg-surface-raised py-1 pl-3 pr-1.5 text-[12px] text-main shadow-[var(--surface-shadow)] motion-reduce:transition-none [-webkit-app-region:no-drag]"
      >
        {recording ? (
          <span
            className="size-2 shrink-0 rounded-full bg-status-danger motion-reduce:animate-none"
            aria-hidden
          />
        ) : (
          <Loader2 className="size-3.5 shrink-0 animate-spin text-tertiary" aria-hidden />
        )}
        {target.open ? (
          <Button
            variant="ghost"
            size="xs"
            onClick={target.open}
            className="h-6 max-w-[180px] rounded-full px-1.5 text-[12px] font-medium text-main"
            aria-label={t('Go to conversation')}
          >
            <span className="truncate">{target.label}</span>
          </Button>
        ) : (
          <span className="max-w-[180px] truncate font-medium text-main">{target.label}</span>
        )}
        <span className="shrink-0 tabular-nums text-tertiary">
          {recording ? formatElapsed(elapsedMs) : t('Transcribing…')}
        </span>
        <div className="flex items-center gap-0.5">
          <IconButton
            size="sm"
            label={t('Stop and save draft')}
            icon={<Square className="size-3 fill-current" />}
            disabled={!recording}
            onClick={() => stopDictationSession()}
          />
          <IconButton
            size="sm"
            label={t('Discard recording')}
            icon={<X className="size-3.5" />}
            onClick={() => cancelDictationSession()}
          />
        </div>
      </div>
    </div>
  )
}
