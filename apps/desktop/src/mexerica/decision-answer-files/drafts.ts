// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { accountLeft, accountScoped } from '../../app/accountStorage.ts'

import type { AnswerFile, AnswerFilesPlace } from './answerFile'

// Memory-only, scoped by the same account, conversation, question and revision as the form.
const sentDrafts = new Map<string, { place: AnswerFilesPlace; files: AnswerFile[] }>()

let account: string | undefined

// The conversation and the Inbox may both have the question open, one of them off screen.
const listeners = new Set<() => void>()

/** Tells a card, now and later, of the files its question's other card changed. */
export function followFiles(
  key: string,
  shown: () => readonly AnswerFile[],
  changed: (files: AnswerFile[]) => void,
) {
  const listener = () => {
    const files = savedDraft(key)

    if (files && files !== shown()) changed(files)
  }

  listener()
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

function clearLeftAccount() {
  const current = accountScoped('')

  if (accountLeft() || account !== current) sentDrafts.clear()
  account = current
}

export function savedDraft(key: string) {
  clearLeftAccount()

  return sentDrafts.get(key)?.files
}

export function forgetOlderFiles(place: AnswerFilesPlace) {
  clearLeftAccount()
  for (const [key, entry] of sentDrafts) {
    const { teamId, sessionId, requestId, revision } = entry.place

    if (
      place.teamId === teamId &&
      place.sessionId === sessionId &&
      place.requestId === requestId &&
      revision < place.revision
    )
      sentDrafts.delete(key)
  }
}

export function forgetAnswerFilesFor(requestId: string) {
  clearLeftAccount()
  for (const [key, entry] of sentDrafts) {
    if (entry.place.requestId === requestId) sentDrafts.delete(key)
  }
}

export function touchDraft(key: string, place: AnswerFilesPlace, files: AnswerFile[]) {
  clearLeftAccount()
  sentDrafts.delete(key)
  if (!accountLeft()) sentDrafts.set(key, { place, files })
  if (sentDrafts.size > 20) sentDrafts.delete(sentDrafts.keys().next().value!)
  for (const listener of listeners) listener()
}

export function clearAnswerFiles(place: { teamId?: string; sessionId: string; requestId: string }) {
  for (const [key, entry] of sentDrafts) {
    const { teamId, sessionId, requestId } = entry.place

    if (place.teamId === teamId && place.sessionId === sessionId && place.requestId === requestId)
      sentDrafts.delete(key)
  }
}

// A transfer interrupted on leaving the card can be retried with the same position.
export function interruptDraftUploads(key: string, active: ReadonlySet<string>) {
  const draft = sentDrafts.get(key)

  if (!draft?.files.some((file) => active.has(file.transferId))) return
  const files = draft.files.map((file) =>
    active.has(file.transferId) ? { ...file, state: 'failed' as const } : file,
  )

  touchDraft(key, draft.place, files)
}
