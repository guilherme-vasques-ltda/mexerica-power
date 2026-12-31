import { ChevronRight, Loader2, Mic, MicOff, Phone, PhoneOff } from 'lucide-react'
import { useEffect } from 'react'

import { parseAtlasError } from '../../../api/errors'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { liveCallErrorText } from '../live-call-errors'

import { endedText, endingText } from './notices'
import { PaceControl } from './PaceControl'
import { liveCalls, useLiveCallState } from './store'

import type { RelayCallRequest } from '../relay-contract'
import type { CallState } from './call'

function statusText(state: CallState) {
  if (state.ending) return endingText(state.ending.reason, state.ending.inSeconds)
  if (state.phase === 'connecting') return t('Connecting…')
  if (state.card) return t('The Bot is asking for your approval. See it in the app.')

  return t('On a call with the Bot')
}

/** How a call that ended is told: the terms asked again, a refusal by its code, or the reason. */
function tellEnded(state: CallState, place: (request: RelayCallRequest) => unknown) {
  const code = state.error === undefined ? undefined : parseAtlasError(state.error).code

  if (code === 'voice_gemini_terms_required' || code === 'voice_gemini_terms_changed') {
    const again = liveCalls.lastRequest()

    if (again) place(again)
  } else if (state.error !== undefined)
    toast.apiError(t('The call could not start'), state.error, {
      fallback: liveCallErrorText(undefined),
    })
  else if (state.ended && state.ended !== 'hangup')
    toast.info(t('The call ended'), endedText(state.ended))
}

/** The call in progress: what it is doing, mute and hang up. */
export function LiveCallBar({
  sessionId,
  place,
  onOpen,
}: {
  sessionId: string
  place: (request: RelayCallRequest) => unknown
  /** Away from the calling conversation: its name leads back to it. */
  onOpen?: () => void
}) {
  const state = useLiveCallState()
  const mine = state?.sessionId === sessionId ? state : null
  const over = mine?.phase === 'ended'

  useEffect(() => {
    if (!mine || !over) return
    tellEnded(mine, place)
    liveCalls.dismiss()
  }, [mine, over, place])

  if (!mine || over) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="surface-raised mb-2 flex items-center gap-2 rounded-xl bg-agentCanvas px-3 py-2"
    >
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-state-hover text-main">
        {mine.phase === 'connecting' ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Phone className="h-4 w-4" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        {onOpen ? (
          <button
            type="button"
            onClick={onOpen}
            className="flex max-w-full items-center gap-0.5 rounded text-left text-[13px] text-main hover:underline"
            title={t('Open conversation')}
            aria-label={
              mine.destination
                ? `${t('Open conversation')}: ${mine.destination}`
                : t('Open conversation')
            }
          >
            <span className="truncate">{mine.destination ?? t('Open conversation')}</span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-secondary rtl:rotate-180" />
          </button>
        ) : (
          mine.destination && (
            <div className="truncate text-[13px] text-main">{mine.destination}</div>
          )
        )}
        <div className="truncate text-xs text-secondary">{statusText(mine)}</div>
      </div>
      <PaceControl state={mine} />
      <button
        type="button"
        onClick={() => liveCalls.setMuted(!mine.muted)}
        className="flex h-7 w-7 items-center justify-center rounded-md text-secondary hover:bg-state-hover hover:text-main"
        title={mine.muted ? t('Unmute') : t('Mute')}
        aria-label={mine.muted ? t('Unmute') : t('Mute')}
        aria-pressed={mine.muted}
      >
        {mine.muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
      </button>
      <button
        type="button"
        onClick={() => liveCalls.end(sessionId)}
        className="flex h-7 w-7 items-center justify-center rounded-md text-error hover:bg-state-hover"
        title={t('Hang up')}
        aria-label={t('Hang up')}
      >
        <PhoneOff className="h-4 w-4" />
      </button>
    </div>
  )
}
