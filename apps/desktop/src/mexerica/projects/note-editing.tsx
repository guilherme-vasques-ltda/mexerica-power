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

/** Says that someone else changed or forgot the shared note this person is editing. */
export function EditedElsewhere({ opened, now }: { opened: ProjectNote; now?: ProjectNote }) {
  if (now && now.text === opened.text && now.kind === opened.kind) return null

  return (
    <div role="status" className="rounded-lg bg-surface-sunken p-2.5 text-[12px]">
      <p className="text-warning">
        {now
          ? t('This note changed elsewhere while you were writing. Choose which version stays.')
          : t('This note was deleted elsewhere')}
      </p>
      {now && (
        <p className="whitespace-pre-wrap break-words">
          {t('Current version')}: {now.text}
        </p>
      )}
    </div>
  )
}
