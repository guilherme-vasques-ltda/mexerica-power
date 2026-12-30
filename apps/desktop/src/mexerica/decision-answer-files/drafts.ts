// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AnswerFile, AnswerFilesPlace } from './useAnswerFiles'

// Only a form that has been sent and refused needs to recover files after it unmounts.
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
