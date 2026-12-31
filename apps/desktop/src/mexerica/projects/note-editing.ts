import { t } from '../../i18n'

import type { NoteDraft, ProjectNote } from './contract'
import type { PrivateNote } from './private-contract'

export type Audience = 'me' | 'project'
export type Editing =
  | { audience: 'project'; note: ProjectNote }
  | { audience: 'me'; note: PrivateNote & { text: string } }

const sameReferences = (a: NoteDraft, b: NoteDraft) =>
  JSON.stringify(a.references ?? []) === JSON.stringify(b.references ?? [])

export function unsavedText(draft: NoteDraft, editing?: Editing): string | null {
  if (!editing)
    return draft.text.trim() || draft.references?.length
      ? t('What you wrote in this new note is not saved.')
      : null
  if (
    draft.text === editing.note.text &&
    draft.kind === editing.note.kind &&
    (editing.audience === 'me' || sameReferences(draft, editing.note))
  )
    return null

  return t('This note has changes that are not saved yet.')
}

/** The draft to save over the note as it is now: citations nobody touched here follow it. */
export function draftOver(draft: NoteDraft, opened: ProjectNote, now: ProjectNote): NoteDraft {
  return now.references && sameReferences(draft, opened)
    ? { ...draft, references: now.references }
    : draft
}
