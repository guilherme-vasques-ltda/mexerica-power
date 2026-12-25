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

import { keepSelectedText, saveAudioDraft, saveTranscriptDraft } from './dictationSessionHelpers'
import { saveNativeAudioRecording } from './nativeAudio'
import { dictationMayWorkAgain } from './voice-to-text'

import type { Takes } from '../../components/agent/panel/voiceTakes'
import type {
  DictationAudioMode,
  DictationPresenter,
  DictationStartOptions,
  DictationTarget,
} from './dictationSessionHelpers'

export function notifySavedDraft(target: DictationTarget): void {
  toast.info(
    t('Dictation saved as draft'),
    t('Added to "{label}".', { label: target.label }),
    target.open ? { action: { label: t('Go to conversation'), onClick: target.open } } : undefined,
  )
}

export function notifyActiveElsewhere(target: DictationTarget): void {
  toast.info(
    t('Dictation is active in another conversation'),
    t('Finish or discard the recording in "{label}" first.', {
      label: target.label,
    }),
    target.open ? { action: { label: t('Go to conversation'), onClick: target.open } } : undefined,
  )
}

function findPresenterForTarget(
  presenters: Map<string, DictationPresenter>,
  target: DictationTarget,
): DictationPresenter | undefined {
  const exact = presenters.get(target.ownerKey)

  if (exact?.draftKey === target.draftKey) return exact
  let hiddenMatch: DictationPresenter | undefined

  for (const presenter of presenters.values()) {
    if (presenter.draftKey !== target.draftKey) continue
    if (presenter.visible) return presenter
    hiddenMatch ??= presenter
  }

  return hiddenMatch
}

export function deliverTranscript(
  presenters: Map<string, DictationPresenter>,
  target: DictationTarget,
  text: string,
  send: boolean,
  again = false,
): void {
  const presenter = findPresenterForTarget(presenters, target)

  if (presenter?.visible) {
    if (again) keepSelectedText()
    presenter.insertText(text)
    if (send) presenter.send()

    return
  }
  if (presenter?.appendHidden) {
    presenter.appendHidden(text)
    notifySavedDraft(target)

    return
  }
  saveTranscriptDraft(target.draftKey, text)
  notifySavedDraft(target)
}

export function deliverAudioAttachment(
  presenters: Map<string, DictationPresenter>,
  target: DictationTarget,
  filePath: string,
): void {
  const presenter = findPresenterForTarget(presenters, target)

  if (presenter?.attachFile) {
    presenter.attachFile(filePath)
    if (!presenter.visible) notifySavedDraft(target)

    return
  }
  saveAudioDraft(target.draftKey, filePath)
  notifySavedDraft(target)
}

/** What sending a recording again needs. */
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
  /** Sent again from the failure notice. */
  again?: boolean
}

/**
 * Sends the same recording again, apart from the microphone: it never disturbs a recording made
 * meanwhile, in a chat, a meeting or another app. The text goes to its chat and is never sent.
 */
function sendAgain(recording: KeptRecording): void {
  const takes = createTakes()
  const gone = recording.field?.gone
  const working = toast.info(t('Transcribing…'), recording.target.label, { timeoutMs: 0 })
  const end = () => {
    takes.discard()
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
    onDone: end,
  })
}

/**
 * The recording is kept only by this notice, in memory, for one press: closing it, or the app,
 * lets it go. A second failure makes a new notice.
 */
export function offerRetry(recording: KeptRecording, err: unknown): void {
  const gone = recording.field?.gone
  // An answer is offered again only when the same recording may still work.
  const again = !recording.field || dictationMayWorkAgain(err)
  let kept: KeptRecording | undefined = again ? recording : undefined
  const take = () => {
    const taken = kept

    kept = undefined
    gone?.removeEventListener('abort', drop)

    return taken
  }
  const notice = toast.apiError(t('Voice input failed'), err, {
    fallback: isNetworkError(err) ? t('Check your connection and try again.') : t('Try again.'),
    action: again
      ? {
          label: t('Try again'),
          onClick: () => {
            const taken = take()

            if (taken) sendAgain(taken)
          },
        }
      : undefined,
    dedupe: false,
  })
  const drop = () => {
    if (notice) toastManager.close(notice)
  }

  if (!notice) return
  toastManager.update(notice, { onClose: take })
  gone?.addEventListener('abort', drop)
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
    field,
  } = finished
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
      else deliverTranscript(presenters, target, text, landing.send, again)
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
