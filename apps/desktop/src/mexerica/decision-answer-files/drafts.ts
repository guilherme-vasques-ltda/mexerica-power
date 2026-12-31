// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { accountLeft, accountScoped } from '../../app/accountStorage.ts'
import { matchingPlaces } from '../../components/agent/panel/decisionFormModel.ts'

import {
  dropKeptAnswers,
  keepAnswer,
  keptChanges,
  onKeptElsewhere,
} from '../question-drafts/kept.ts'

import type { AnswerFile, AnswerFilesPlace } from './answerFile'
import type { DecisionQuestion } from '../../components/agent/panel/decisionFormModel'

export type AnswerFilesDraft = {
  key: string
  files: AnswerFile[]
  restored: boolean
  place?: AnswerFilesPlace
  questions?: readonly DecisionQuestion[]
  carried?: boolean
}

export function draftKey(place?: AnswerFilesPlace, userId?: string) {
  return place && userId
    ? accountScoped(
        JSON.stringify([userId, place.teamId, place.sessionId, place.requestId, place.revision]),
      )
    : ''
}

export function carryMatchingFiles(
  next: AnswerFilesDraft,
  prior: AnswerFilesDraft,
  userId?: string,
): AnswerFilesDraft {
  const { place } = next

  if (
    !place ||
    !next.key ||
    !prior.place ||
    !prior.questions ||
    !next.questions ||
    prior.place.revision >= place.revision ||
    prior.key !== draftKey({ ...place, revision: prior.place.revision }, userId) ||
    savedDraft(next.key) !== undefined
  )
    return next
  const order = matchingPlaces(prior.questions, next.questions)
  const files = (savedDraft(prior.key) ?? []).flatMap((file): AnswerFile[] => {
    const index = order.indexOf(file.index)

    return file.submitted || index < 0 || next.questions?.[index]?.options.length !== 0
      ? []
      : [{ ...file, index, state: 'failed', reference: undefined }]
  })

  return files.length ? { ...next, files, restored: true, carried: true } : next
}

// Scoped by the same account, conversation, question and revision as the form.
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

  const stop = onKeptElsewhere(listener)

  listener()
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
    stop()
  }
}

function clearLeftAccount() {
  const current = accountScoped('')
  const entered = account !== current

  if (accountLeft() || entered) sentDrafts.clear()
  account = current
  if (accountLeft()) return
  for (const [key, kept] of keptChanges('files', entered)) {
    const held = sentDrafts.get(key)
    const { place, files } = (kept ?? {}) as { place?: AnswerFilesPlace; files?: unknown }

    if (place && Array.isArray(files))
      sentDrafts.set(key, { place, files: files.flatMap(reopened) })
    else if (held) sentDrafts.set(key, { ...held, files: [] })
  }
}

/** A file kept on disk, as another window or the next opening shows it: no upload goes on there. */
function reopened(kept: AnswerFile | null): AnswerFile[] {
  if (
    !kept ||
    ![kept.id, kept.transferId, kept.name, kept.path].every((text) => typeof text === 'string') ||
    !Number.isSafeInteger(kept.index)
  )
    return []
  const uploaded = kept.state === 'ready' && typeof kept.reference?.groupId === 'string'

  return [{ ...kept, state: uploaded ? 'ready' : 'failed' }]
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
    ) {
      sentDrafts.delete(key)
      keepAnswer('files', key, undefined)
    }
  }
}

export function forgetAnswerFilesFor(requestId: string) {
  clearLeftAccount()
  dropKeptAnswers('files', (place) => place.requestId === requestId)
  for (const [key, entry] of sentDrafts) {
    if (entry.place.requestId === requestId) sentDrafts.delete(key)
  }
}

export function touchDraft(key: string, place: AnswerFilesPlace, files: AnswerFile[]) {
  clearLeftAccount()
  sentDrafts.delete(key)
  if (!accountLeft()) sentDrafts.set(key, { place, files })
  if (sentDrafts.size > 20) sentDrafts.delete(sentDrafts.keys().next().value!)
  keepAnswer(
    'files',
    key,
    files.length ? { place, files: files.map((file) => ({ ...file, progress: 0 })) } : undefined,
  )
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
