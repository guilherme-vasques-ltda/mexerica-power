// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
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
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'

import { saveAudioDraft, saveTranscriptDraft } from './dictationSessionHelpers'
import { saveNativeAudioRecording } from './nativeAudio'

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
): void {
  const presenter = findPresenterForTarget(presenters, target)

  if (presenter?.visible) {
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

export async function finalizeDictationRecording({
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
}: {
  id: number
  mode: DictationAudioMode
  target: DictationTarget
  chunks: Blob[]
  type: string
  seconds?: number
  takes: Takes
  presenters: Map<string, DictationPresenter>
  transcribe: DictationStartOptions['transcribe']
  canSubscribe: boolean
  getCurrentUserId?: () => string | undefined
  onDone: () => void
}): Promise<void> {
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

    if (landing) deliverTranscript(presenters, target, text, landing.send)
    else if (takes.isCurrent(id) && !text.trim())
      toast.info(t('No speech was heard'), t('Try again closer to the microphone.'))
  } catch (err: unknown) {
    if (!target.teamId || !isSubscriptionRequired(err)) {
      if (takes.isCurrent(id)) toast.apiError(t('Voice input failed'), err)

      return
    }
    markVoiceUnsubscribed(target.teamId)
    if (takes.isCurrent(id)) voiceSubscriptionToast(target.teamId, canSubscribe)
  } finally {
    if (takes.isCurrent(id)) onDone()
  }
}
