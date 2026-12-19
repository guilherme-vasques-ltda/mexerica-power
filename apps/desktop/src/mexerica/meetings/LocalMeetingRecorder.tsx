import { Mic } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'

import { useLocalMeetingPhase } from './localMeetingHooks'
import { cancelLocalMeeting, startLocalMeeting } from './localMeetingSession'

import type { NotesScope } from '../personal-notes/contract'

const fieldClass =
  'h-9 w-full rounded-lg border border-main bg-surface px-3 text-[13px] text-main outline-none focus:border-line-focus'

/**
 * Setup for a bot-free recording, shown inside the Notes page. Consent starts unchecked every
 * time it opens; the recording itself lives in `localMeetingSession`, so leaving Notes keeps it.
 */
export function LocalMeetingSetup({
  scope,
  disabled,
  onClose,
  onSaved,
}: {
  scope: NotesScope
  disabled?: boolean
  onClose: () => void
  onSaved?: (noteId: string) => void
}) {
  const [title, setTitle] = useState('')
  const [participants, setParticipants] = useState('')
  const [consent, setConsent] = useState(false)
  const phase = useLocalMeetingPhase()
  const close = () => {
    if (phase === 'starting') cancelLocalMeeting()
    onClose()
  }

  const start = async () => {
    if (!consent || disabled) return
    const started = await startLocalMeeting({
      scope,
      title,
      participants: participants
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean),
      consentConfirmed: true,
      onSaved,
    })

    if (started) onClose()
  }

  return (
    <section
      aria-labelledby="local-meeting-setup-title"
      className="w-full max-w-[560px] space-y-4 self-center rounded-xl border border-main bg-surface p-4"
      onKeyDown={(event) => {
        if (event.key === 'Escape') close()
      }}
    >
      <div className="space-y-1">
        <h2 id="local-meeting-setup-title" className="text-[14px] font-semibold text-main">
          {t('Record meeting')}
        </h2>
        <p className="text-[12.5px] text-secondary">
          {t(
            'Records your microphone on this computer, with no bot in the call. Up to 20 minutes. The audio is sent only to transcription and is not stored.',
          )}
        </p>
      </div>
      <label className="block space-y-1">
        <span className="text-[12px] font-medium text-main">{t('Meeting title')}</span>
        <input
          type="text"
          className={fieldClass}
          placeholder={t('e.g. Client alignment')}
          value={title}
          maxLength={200}
          autoFocus
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label className="block space-y-1">
        <span className="text-[12px] font-medium text-main">
          {t('Participants (optional, comma separated)')}
        </span>
        <input
          type="text"
          className={fieldClass}
          placeholder={t('e.g. Ana, Lucas')}
          value={participants}
          onChange={(event) => setParticipants(event.target.value)}
        />
      </label>
      <div className="flex items-start gap-2">
        <Checkbox
          id="local-meeting-consent"
          className="mt-0.5"
          checked={consent}
          onCheckedChange={(checked) => setConsent(checked)}
        />
        <label htmlFor="local-meeting-consent" className="cursor-pointer text-[13px] text-main">
          {t('I have notified participants that this meeting will be recorded.')}
        </label>
      </div>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="secondary" onClick={close}>
          {t('Cancel')}
        </Button>
        <Button
          size="sm"
          disabled={!consent || disabled || phase !== 'idle'}
          onClick={() => void start()}
        >
          <Mic className="size-3.5" aria-hidden />
          {t('Start recording')}
        </Button>
      </div>
    </section>
  )
}
