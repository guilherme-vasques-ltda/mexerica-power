import { t } from '../../i18n'

import type { ProjectNote } from './contract'

export const asItem = (note: ProjectNote) => ({
  id: note.id,
  title: note.text,
  revision: note.contentRevision ?? note.version,
  caption: note.kind === 'decision' ? t('Decision') : t('Note'),
  updatedAt: note.updatedAt,
  references: note.references ?? [],
  reviewable: note.kind === 'decision',
})

/** A previous server can still report authorship after a change to viewer. */
export function readOnlyNotes(notes: ProjectNote[] = []) {
  return notes.map((note) => ({ ...note, canManage: false }))
}
