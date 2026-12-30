// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AnswerFile, AnswerFilesPlace } from './useAnswerFiles'

// Memory-only, scoped by the same account, conversation, question and revision as the form.
export const sentDrafts = new Map<string, { place: AnswerFilesPlace; files: AnswerFile[] }>()

export function touchDraft(key: string, place: AnswerFilesPlace, files: AnswerFile[]) {
  sentDrafts.delete(key)
  sentDrafts.set(key, { place, files })
  if (sentDrafts.size > 20) sentDrafts.delete(sentDrafts.keys().next().value!)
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

  if (!draft) return
  const files = draft.files.map((file) =>
    active.has(file.transferId) ? { ...file, state: 'failed' as const } : file,
  )

  touchDraft(key, draft.place, files)
}
