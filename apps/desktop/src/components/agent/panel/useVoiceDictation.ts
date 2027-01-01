// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'

import { isAccountGone } from '../../../api/errors'
import { useKeepsDesktopOpen } from '../../../mexerica/desktop-updates/restartActivity'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { useStableCallback } from '../../../hooks/useStableCallback'
import { useTeamRole } from '../../../hooks/useTeamRole'
import { locale, t } from '../../../i18n'
import { inField, offerAtLimit, offerRetry } from '../../../mexerica/voice/dictationDelivery'
import {
  NO_METER,
  meterStream,
  microphoneHelp,
} from '../../../mexerica/voice/dictationSessionHelpers'
import { openMicrophoneStream } from '../../../mexerica/voice/microphone'
import {
  useDictationTranscriber,
  useOwnKeyDictation,
  usePersonalDictation,
} from '../../../mexerica/voice/use-dictation-transcriber'
import { toast } from '../../ui/toast'

import {
  MAX_RECORDING_MS,
  VOICE_PROMPT,
  appendLevel,
  dictationText,
  openMicrophone,
  recordingFilename,
  recordingMimeType,
} from './voiceDictation'
import {
  isSubscriptionRequired,
  markVoiceUnsubscribed,
  needsVoiceSubscription,
  planAllowsVoice,
  voiceSubscriptionToast,
} from './voiceSubscription'
import { createTakes } from './voiceTakes'

export type VoicePhase =
  { kind: 'idle' } | { kind: 'recording'; startedAt: number } | { kind: 'transcribing' }

/**
 * One voice-input take: record, then transcribe and hand the text over.
 * Cancelling, or the composer going away, discards the recording. With
 * `meter`, `levels` holds the take's recent microphone levels for a waveform.
 * `stop({ send: true })` asks the caller to send the text once it is in.
 * A take that reaches the longest one waits in a notice, and is sent only from there.
 * With `retry`, a failed take's notice can send it again while the caller stays open; that text
 * is never sent. Each take's text comes back with what it was `about` as it started.
 */
export function useVoiceDictation<About>({
  teamId,
  onText,
  about,
  meter = false,
  retry = false,
}: {
  teamId?: string
  onText: (text: string, options: { send: boolean; about?: About }) => void
  about?: About
  meter?: boolean
  retry?: boolean
}) {
  const [phase, setPhase] = useState<VoicePhase>({ kind: 'idle' })

  useKeepsDesktopOpen(phase.kind !== 'idle')
  const transcribe = useDictationTranscriber()
  const ownKey = useOwnKeyDictation()
  const personal = usePersonalDictation()
  const [now, setNow] = useState(() => Date.now())
  const [levels, setLevels] = useState<number[]>([])
  const recorder = useRef<MediaRecorder | null>(null)
  // Which take's transcript may still land, and whether ↑ asked to send it.
  // Created once, on the first render; it never changes, so it needs no ref.
  const [takes] = useState(createTakes)
  // Aborted when the caller goes away, or its team or person changes: no recording outlives it.
  const open = useRef<AbortController | null>(null)
  const userId = useCurrentUser()?.id
  // Set by Discard and by unmounting: a take that was still asking for the microphone is
  // dropped when the stream arrives, and a finished one is not transcribed.
  const discard = useRef(false)
  const opening = useRef(false)
  const atLimit = useRef(false)
  const deliver = useStableCallback(onText)
  // Only an administrator can subscribe; a role still loading gets Subscribe, as Billing explains.
  const role = useTeamRole(teamId)
  const canSubscribe = useRef(true)

  useEffect(() => {
    canSubscribe.current = role === undefined || role === 'ADMINISTRATOR'
  }, [role])

  useEffect(() => {
    const here = new AbortController()

    open.current = here

    return () => here.abort()
  }, [teamId, userId])

  const stop = useCallback(
    (options?: { send?: boolean; atLimit?: boolean }) => {
      if (recorder.current?.state !== 'recording') return
      atLimit.current = options?.atLimit === true
      takes.stop(options)
      recorder.current.stop()
    },
    [takes],
  )

  // While recording this discards the take; while transcribing, its transcript.
  const cancel = useCallback(() => {
    discard.current = true
    takes.discard()
    if (recorder.current?.state === 'recording') recorder.current.stop()
    else setPhase((current) => (current.kind === 'transcribing' ? { kind: 'idle' } : current))
  }, [takes])

  const start = useCallback(async () => {
    // One take at a time, including one still waiting on the permission prompt.
    if ((!teamId && !personal.offered) || recorder.current || opening.current) return
    opening.current = true
    atLimit.current = false
    discard.current = false
    const gone = open.current?.signal
    const personalHeld = teamId ? null : await personal.held()

    if (personalHeld) {
      opening.current = false
      toast.info(t('Voice input'), personalHeld)

      return
    }
    // Refused before: ask the plan again, since a teammate may have subscribed since.
    if (
      teamId &&
      needsVoiceSubscription(teamId) &&
      !(await ownKey()) &&
      !(await planAllowsVoice(teamId))
    ) {
      opening.current = false
      voiceSubscriptionToast(teamId, canSubscribe.current)

      return
    }
    let stream: MediaStream | null

    try {
      stream = await openMicrophone(
        () => openMicrophoneStream(),
        () => discard.current,
      )
    } catch (cause) {
      if (!discard.current) toast.error(t('Voice input could not start'), microphoneHelp(cause))

      return
    } finally {
      opening.current = false
    }
    if (!stream) return
    const mimeType = recordingMimeType((type) => MediaRecorder.isTypeSupported(type))
    let media: MediaRecorder

    try {
      media = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
    } catch (cause) {
      // Nothing records, so nothing would ever stop the microphone: stop it here.
      for (const track of stream.getTracks()) track.stop()
      toast.error(t('Voice input could not start'), microphoneHelp(cause))

      return
    }
    const chunks: Blob[] = []
    const id = takes.begin()
    let stopMeter = NO_METER

    setLevels([])
    if (meter) {
      // A waveform that cannot start leaves the take recording without one.
      try {
        stopMeter = meterStream(stream, (level) => setLevels((prev) => appendLevel(prev, level)))
      } catch {
        stopMeter = NO_METER
      }
    }

    media.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data)
    }
    media.onstop = () => {
      stopMeter()
      for (const track of stream.getTracks()) track.stop()
      recorder.current = null
      if (discard.current || chunks.length === 0) {
        setPhase({ kind: 'idle' })

        return
      }
      const type = media.mimeType !== '' ? media.mimeType : (mimeType ?? 'audio/webm')

      const recording = { chunks, type, transcribe, canSubscribe: canSubscribe.current }
      // Drawn at once: a second one landing in the same tick joins this text.
      const insert = (said: string) => flushSync(() => deliver(said, { send: false, about }))

      if (atLimit.current) {
        takes.discard()
        setPhase({ kind: 'idle' })
        if (gone && !gone.aborted) offerAtLimit(inField(recording, teamId, insert, gone))

        return
      }
      // Once handed over, sending the recording again would put the text in twice.
      let delivered = false

      setPhase({ kind: 'transcribing' })
      void new Blob(chunks, { type })
        .arrayBuffer()
        .then((buffer) =>
          transcribe(
            teamId,
            { filename: recordingFilename(type), bytes: new Uint8Array(buffer), contentType: type },
            VOICE_PROMPT,
            () => !takes.isCurrent(id),
            takes.signal(id),
          ),
        )
        .then((reply) => dictationText(reply, locale))
        .then((text) => {
          const landing = takes.land(id, text)

          if (landing) {
            delivered = true
            deliver(text, { ...landing, about })
          } else if (takes.isCurrent(id) && !text.trim())
            toast.info(t('No speech was heard'), t('Try again closer to the microphone.'))
        })
        .catch((err: unknown) => {
          if (!teamId || !isSubscriptionRequired(err)) {
            if (!takes.isCurrent(id)) return
            if (!retry || !gone || gone.aborted || delivered || isAccountGone(err))
              toast.apiError(t('Voice input failed'), err)
            else offerRetry(inField(recording, teamId, insert, gone), err)

            return
          }
          markVoiceUnsubscribed(teamId)
          if (takes.isCurrent(id)) voiceSubscriptionToast(teamId, canSubscribe.current)
        })
        .finally(() => {
          if (takes.isCurrent(id)) setPhase({ kind: 'idle' })
        })
    }
    recorder.current = media
    media.start(1000)
    setNow(Date.now())
    setPhase({ kind: 'recording', startedAt: Date.now() })
  }, [teamId, about, deliver, meter, retry, takes, transcribe, personal.offered, personal.held])

  const toggle = useCallback(() => {
    if (phase.kind === 'recording') stop()
    else if (phase.kind === 'idle') void start()
  }, [phase.kind, start, stop])

  // The timer, and the cap that ends a take left running.
  useEffect(() => {
    if (phase.kind !== 'recording') return
    const id = setInterval(() => {
      setNow(Date.now())
      if (Date.now() - phase.startedAt >= MAX_RECORDING_MS) stop({ atLimit: true })
    }, 500)

    return () => clearInterval(id)
  }, [phase, stop])

  useEffect(
    () => () => {
      discard.current = true
      takes.discard()
      if (recorder.current?.state === 'recording') recorder.current.stop()
    },
    [takes],
  )

  return {
    phase,
    elapsedMs: phase.kind === 'recording' ? now - phase.startedAt : 0,
    levels,
    available: Boolean(teamId) || personal.offered,
    start,
    stop,
    cancel,
    toggle,
  }
}
