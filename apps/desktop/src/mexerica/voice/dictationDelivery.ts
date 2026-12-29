// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isAccountGone, isNetworkError } from '../../api/errors'
import {
  VOICE_PROMPT,
  dictationText,
  recordingFilename,
} from '../../components/agent/panel/voiceDictation'
import {
  isSubscriptionRequired,
  markVoiceUnsubscribed,
  voiceSubscriptionToast,
} from '../../components/agent/panel/voiceSubscription'
import { createTakes } from '../../components/agent/panel/voiceTakes'
import { toast, toastManager } from '../../components/ui/toast'
import { locale, t } from '../../i18n'

import { keepDesktopOpen } from '../desktop-updates/restartActivity'

import { deliverAudioAttachment, deliverTranscript } from './dictationPresenter'
import { saveNativeAudioRecording } from './nativeAudio'
import { keepOnNotice } from './recordingNotice'
import { dictationMayWorkAgain } from './voice-to-text'

import type { Takes } from '../../components/agent/panel/voiceTakes'
import type {
  DictationAudioMode,
  DictationPresenter,
  DictationStartOptions,
  DictationTarget,
} from './dictationSessionHelpers'

export {
  notifyActiveElsewhere,
  notifySavedDraft,
  deliverAudioAttachment,
  deliverTranscript,
} from './dictationPresenter'

/** What sending a kept recording needs. */
type KeptRecording = {
  target: DictationTarget
  chunks: Blob[]
  type: string
  seconds?: number
  presenters: Map<string, DictationPresenter>
  transcribe: DictationStartOptions['transcribe']
  canSubscribe: boolean
  getCurrentUserId?: () => string | undefined
  /** The answer field it was dictated in, which takes the text instead of a chat. */
  field?: {
    insertText: (text: string) => void
    /** Aborted when the field closes or its team or person changes: the recording goes with it. */
    gone: AbortSignal
  }
}

type FinishedRecording = KeptRecording & {
  id: number
  mode: DictationAudioMode
  takes: Takes
  onDone: () => void
  /** Sent from a notice. */
  again?: boolean
  /** It reached the longest one. */
  atLimit?: boolean
}

/**
 * Sends a kept recording, apart from the microphone: it never disturbs a recording made
 * meanwhile, in a chat, a meeting or another app. The text goes to its chat and is never sent.
 */
function sendAgain(recording: KeptRecording): void {
  const takes = createTakes()
  const gone = recording.field?.gone
  const allowRestart = keepDesktopOpen()
  const working = toast.info(t('Transcribing…'), recording.target.label, { timeoutMs: 0 })
  const end = () => {
    takes.discard()
    allowRestart()
    window.removeEventListener('pagehide', end)
    gone?.removeEventListener('abort', end)
    toastManager.close(working)
  }

  window.addEventListener('pagehide', end)
  gone?.addEventListener('abort', end)
  void finalizeDictationRecording({
    ...recording,
    id: takes.begin(),
    mode: 'transcribe',
    takes,
    again: true,
    atLimit: false,
    onDone: end,
  })
}

/** A second failure makes a new notice. */
export function offerRetry(recording: KeptRecording, err: unknown): void {
  // An answer is offered again only when the same recording may still work.
  const again = !recording.field || dictationMayWorkAgain(err)

  keepOnNotice(again ? recording : undefined, recording.field?.gone, sendAgain, (press) =>
    toast.apiError(t('Voice input failed'), err, {
      fallback: isNetworkError(err) ? t('Check your connection and try again.') : t('Try again.'),
      action: again ? { label: t('Try again'), onClick: press } : undefined,
      dedupe: false,
    }),
  )
}

/**
 * A recording that reached the longest one. The microphone may have been forgotten, and the service
 * may charge for what it hears, so it is sent only on a press.
 */
export function offerAtLimit(recording: KeptRecording): void {
  keepOnNotice(recording, recording.field?.gone, sendAgain, (press) =>
    toast.info(t('Dictation stopped'), t('Time limit reached'), {
      action: { label: t('Transcribe audio'), onClick: press },
      timeoutMs: 0,
      // Each notice holds its own recording.
      dedupe: false,
    }),
  )
}

/** A recording made outside a chat: `insertText` takes its text, until `gone`. */
export function inField(
  recording: Pick<KeptRecording, 'chunks' | 'type' | 'transcribe' | 'canSubscribe'>,
  teamId: string | undefined,
  insertText: (text: string) => void,
  gone: AbortSignal,
): KeptRecording {
  return {
    ...recording,
    target: { ownerKey: '', draftKey: '', label: '', teamId },
    presenters: new Map(),
    field: { insertText, gone },
  }
}

export async function finalizeDictationRecording(finished: FinishedRecording): Promise<void> {
  const {
    id,
    mode,
    target,
    chunks,
    type,
    seconds,
    takes,
    presenters,
    transcribe,
    canSubscribe,
    getCurrentUserId,
    onDone,
    again,
    atLimit,
    field,
  } = finished

  if (atLimit) {
    takes.discard()
    onDone()
    offerAtLimit(finished)

    return
  }
  // Once handed over, sending the recording again would put the text in twice.
  let delivered = false
  const accountChanged = () =>
    target.userId !== undefined &&
    getCurrentUserId !== undefined &&
    getCurrentUserId() !== target.userId

  try {
    const buffer = await new Blob(chunks, { type }).arrayBuffer()
    const recording = {
      filename: recordingFilename(type),
      bytes: new Uint8Array(buffer),
      contentType: type,
      ...(seconds ? { seconds } : {}),
    }

    if (mode === 'attach' && target.supportsNativeAudio) {
      const savedPath = await saveNativeAudioRecording(recording)

      if (!takes.isCurrent(id) || accountChanged()) return
      if (savedPath) {
        delivered = true
        deliverAudioAttachment(presenters, target, savedPath)

        return
      }
    }

    const reply = await transcribe(
      target.teamId,
      recording,
      VOICE_PROMPT,
      () => !takes.isCurrent(id) || accountChanged(),
      takes.signal(id),
    )
    const text = await dictationText(reply, locale)

    if (accountChanged()) return
    const landing = takes.land(id, text)

    if (landing) {
      delivered = true
      if (field) field.insertText(text)
      else deliverTranscript(presenters, target, text, landing.send, again, seconds)
    } else if (takes.isCurrent(id) && !text.trim())
      toast.info(t('No speech was heard'), t('Try again closer to the microphone.'))
  } catch (err: unknown) {
    if (!target.teamId || !isSubscriptionRequired(err)) {
      if (!takes.isCurrent(id) || accountChanged() || isAccountGone(err)) return
      if (delivered) toast.apiError(t('Voice input failed'), err)
      else offerRetry(finished, err)

      return
    }
    markVoiceUnsubscribed(target.teamId)
    if (takes.isCurrent(id)) voiceSubscriptionToast(target.teamId, canSubscribe)
  } finally {
    if (takes.isCurrent(id)) onDone()
  }
}
