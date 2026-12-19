import { Mic } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'

import {
  getLocalMeetingSnapshot,
  startLocalMeeting,
  subscribeLocalMeeting,
} from './localMeetingSession'

import type { NotesScope } from '../personal-notes/contract'

/**
 * Bot-free local meeting capture trigger embedded inside Notes. Hidden on web builds
 * where desktop IPC transcription is unavailable. Always resets consent before opening
 * and delegates recording lifecycle to `localMeetingSession` so leaving Notes never
 * discards an active recording.
 */
export function LocalMeetingRecorder({
  scope,
  disabled,
  onSaved,
}: {
  scope: NotesScope
  disabled?: boolean
  onSaved?: (noteId: string) => void
}) {
  const [setupOpen, setSetupOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [participants, setParticipants] = useState('')
  const [consent, setConsent] = useState(false)
  const meeting = useSyncExternalStore(
    subscribeLocalMeeting,
    getLocalMeetingSnapshot,
    getLocalMeetingSnapshot,
  )

  // Hide on web builds without Electron transcription IPC.
  if (typeof window === 'undefined' || !window.api?.voiceTranscribe) return null

  const openModal = () => {
    setConsent(false)
    setSetupOpen(true)
  }

  const handleStart = async () => {
    if (!consent || disabled) return
    const attendeeList = participants
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean)
    const started = await startLocalMeeting({
      scope,
      title,
      participants: attendeeList,
      consentConfirmed: true,
      onSaved,
    })

    if (started) {
      setTitle('')
      setParticipants('')
      setConsent(false)
      setSetupOpen(false)
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        disabled={disabled || meeting.phase !== 'idle'}
        onClick={openModal}
      >
        <Mic className="size-3.5" aria-hidden />
        {t('Record meeting')}
      </Button>

      <Modal
        open={setupOpen}
        title={t('Record meeting locally')}
        width={480}
        onClose={() => {
          setConsent(false)
          setSetupOpen(false)
        }}
      >
        <div className="space-y-4 p-4 text-[13px]">
          <p className="rounded-lg border border-line-control bg-surface-raised p-3 text-[12.5px] text-secondary">
            {t(
              'Records your microphone directly on this computer with no visible bot in the call. Notify participants before recording. Limit: 20 minutes per recording.',
            )}
          </p>
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-main">{t('Meeting title')}</span>
            <input
              type="text"
              className="h-9 w-full rounded-lg border border-main bg-surface px-3 text-[13px] text-main outline-none focus:border-line-focus"
              placeholder={t('e.g. Client alignment')}
              value={title}
              maxLength={200}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-main">
              {t('Participants (optional, comma separated)')}
            </span>
            <input
              type="text"
              className="h-9 w-full rounded-lg border border-main bg-surface px-3 text-[13px] text-main outline-none focus:border-line-focus"
              placeholder={t('e.g. Ana, Lucas')}
              value={participants}
              onChange={(event) => setParticipants(event.target.value)}
            />
          </label>
          <div className="flex items-start gap-2.5 rounded-lg border border-main p-3 text-[12.5px] text-main">
            <Checkbox
              id="local-meeting-consent"
              className="mt-0.5"
              checked={consent}
              onCheckedChange={(checked) => setConsent(checked)}
            />
            <label htmlFor="local-meeting-consent" className="cursor-pointer">
              {t('I have notified participants that this meeting will be recorded.')}
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setConsent(false)
                setSetupOpen(false)
              }}
            >
              {t('Cancel')}
            </Button>
            <Button
              size="sm"
              disabled={!consent || meeting.phase === 'starting'}
              onClick={() => void handleStart()}
            >
              <Mic className="size-3.5" aria-hidden />
              {t('Start recording')}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  )
}
