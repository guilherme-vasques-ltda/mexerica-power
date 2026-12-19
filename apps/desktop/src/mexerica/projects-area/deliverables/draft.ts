// Project deliverable form values, checks and conversion to what the server accepts.
import { DELIVERABLE_LIMITS, isFolder, isWebLink } from './contract.ts'
import { t } from '../../../i18n'

import type {
  Deliverable,
  DeliverableChanges,
  DeliverableDraft,
  DeliverableKind,
  DeliverableStatus,
} from './contract.ts'

export type DeliverableFormDraft = {
  kind: DeliverableKind
  title: string
  folder: string
  status: DeliverableStatus
  content: string
  link: string
}

export const emptyDraft = (): DeliverableFormDraft => ({
  kind: 'plan',
  title: '',
  folder: '',
  status: 'todo',
  content: '',
  link: '',
})

export const draftFrom = (item: Deliverable): DeliverableFormDraft => ({
  kind: item.kind,
  title: item.title,
  folder: item.folder,
  status: item.status,
  content: item.content,
  link: item.link ?? '',
})

export const isDraftDirty = (draft: DeliverableFormDraft, item: Deliverable): boolean =>
  draft.kind !== item.kind ||
  draft.title !== item.title ||
  draft.folder !== item.folder ||
  draft.status !== item.status ||
  draft.content !== item.content ||
  (draft.kind === 'file' ? draft.link : '') !== (item.link ?? '')

/** What to tell the person before sending a draft, or null when it can go. */
export function draftProblem(draft: DeliverableFormDraft): string | null {
  if (!draft.title.trim()) return t('Give the deliverable a title.')
  if (new TextEncoder().encode(draft.content).length > DELIVERABLE_LIMITS.contentBytes)
    return t('The deliverable is too large. Shorten the text and try again.')
  if (!isFolder(draft.folder.trim()))
    return t('Use up to three folder levels, with no slashes at the ends.')
  const link = draft.link.trim()

  if (draft.kind === 'file' && link && !isWebLink(link))
    return t('Enter a web address starting with http:// or https://.')

  return null
}

export function createDraft(draft: DeliverableFormDraft): DeliverableDraft {
  const link = draft.kind === 'file' ? draft.link.trim() : ''

  return {
    kind: draft.kind,
    title: draft.title.trim(),
    folder: draft.folder.trim(),
    status: draft.status,
    content: draft.content,
    ...(link ? { link } : {}),
  }
}

export function changesFromDraft(draft: DeliverableFormDraft): DeliverableChanges {
  const link = draft.kind === 'file' ? draft.link.trim() || null : null

  return {
    kind: draft.kind,
    title: draft.title.trim(),
    folder: draft.folder.trim(),
    status: draft.status,
    content: draft.content,
    link,
  }
}
