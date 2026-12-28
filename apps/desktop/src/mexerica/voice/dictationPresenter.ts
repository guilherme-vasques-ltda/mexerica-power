import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { keepSelectedText, saveAudioDraft, saveTranscriptDraft } from './dictationSessionHelpers'
import { needsDictationReview } from './repeatedDictation'

import type { DictationTarget, DictationPresenter } from './dictationSessionHelpers'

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
  seconds?: number,
): void {
  const presenter = findPresenterForTarget(presenters, target)

  if (presenter?.visible) {
    if (again) keepSelectedText()
    presenter.insertText(text)
    if (send && needsDictationReview(text, seconds)) {
      toast.info(
        t('Dictation saved as draft'),
        t('A phrase may have repeated. Review the text before sending.'),
      )
    } else if (send) presenter.send()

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
