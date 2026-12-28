import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import { SlidersHorizontal } from 'lucide-react'

import { VOICE_PACES } from '../../../../shared/mexerica/voice/bot-voice-areas'
import { toast } from '../../../components/ui/toast'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { paceLabel } from '../blocks/bot-voice-options'
import { useBotArea } from '../use-bot-voice-areas'

import { keepPace, keepsPace } from './keep-pace'
import { liveCalls } from './store'
import { CallVoiceChoices } from './VoiceControl'

import type { Pace } from '../../../../shared/mexerica/voice/bot-voice-areas'
import type { CallPace, CallState } from './state'

function statusText({ asked, refused }: CallPace, kept: boolean) {
  if (asked) return t('Changing the pace…')
  if (refused) return t('The pace did not change. The call goes on.')

  return kept ? t("Also kept for this Bot's next calls.") : t('Only for this call.')
}

/** The three paces of an open call; the one marked is the one the voice confirmed. */
export function PaceChoices({
  pace,
  kept,
  pick,
}: {
  pace: CallPace
  kept: boolean
  pick: (pace: Pace) => void
}) {
  return (
    <>
      <div role="group" aria-label={t('Speaking pace')} className="flex gap-1">
        {VOICE_PACES.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={pace.current === value}
            aria-disabled={Boolean(pace.asked)}
            onClick={() => pick(value)}
            className={clsx(
              'min-h-8 min-w-0 flex-1 rounded-md px-2 text-[13px] outline-none focus-visible:ring-1 focus-visible:ring-line-focus',
              pace.current === value
                ? 'bg-state-hover font-semibold text-main'
                : 'text-secondary hover:bg-state-hover hover:text-main',
              pace.asked === value && 'animate-pulse',
              pace.asked && 'cursor-default',
            )}
          >
            {paceLabel(value)}
          </button>
        ))}
      </div>
      {/* Always two lines tall: the popover grows upwards and would move the buttons away. */}
      <p role="status" className="m-0 min-h-9 text-[12px] leading-[18px] text-secondary">
        {statusText(pace, kept)}
      </p>
    </>
  )
}

function CallPaceChoices({ sessionId, pace }: { sessionId: string; pace: CallPace }) {
  const userId = useCurrentUser()?.id ?? ''
  const request = liveCalls.lastRequest()
  const teamId = request?.teamId ?? ''
  const own = request?.useBotSettings === true
  const kept = keepsPace(useBotArea(userId, teamId, 'live', sessionId, own).data?.value)
  const save = (value: Pace) => {
    if (!kept) return
    keepPace(userId, teamId, sessionId, value).catch(() =>
      toast.error(t('The pace changed on this call, but it was not saved for the next ones.')),
    )
  }

  return (
    <PaceChoices
      pace={pace}
      kept={kept}
      pick={(value) => liveCalls.setPace(value, () => save(value))}
    />
  )
}

const heading = 'm-0 text-[13px] font-semibold text-main'

/**
 * The pace and the voice of the call in progress. The pace changes now: a Gemini call says it
 * cannot, and a call whose server does not offer it leaves it out. The voice waits for the next call.
 */
export function PaceControl({ state }: { state: CallState }) {
  const { pace, phase, provider, sessionId } = state

  if (phase !== 'live') return null

  return (
    <Popover.Root>
      <Popover.Trigger
        className="flex h-7 w-7 items-center justify-center rounded-md text-secondary hover:bg-state-hover hover:text-main"
        title={t('Voice and pace')}
        aria-label={t('Voice and pace')}
      >
        <SlidersHorizontal className="h-4 w-4" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="top" align="end" sideOffset={8} className="z-floating">
          <Popover.Popup
            aria-label={t('Voice and pace')}
            className="flex w-64 max-w-[calc(100vw-16px)] flex-col gap-2 rounded-lg border border-line-control/60 bg-surface-raised p-3 shadow-[shadow:var(--surface-shadow)] outline-none"
          >
            {(pace || provider === 'google') && (
              <>
                <h3 className={heading}>{t('Speaking pace')}</h3>
                {pace ? (
                  <CallPaceChoices sessionId={sessionId} pace={pace} />
                ) : (
                  <p className="m-0 text-[12px] text-secondary">
                    {t('Gemini does not let the speaking pace change.')}
                  </p>
                )}
                <div className="border-t border-line-control/60" />
              </>
            )}
            <h3 className={heading}>{t('Voice')}</h3>
            <CallVoiceChoices state={state} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
