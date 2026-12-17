import { t, locale } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { newOperation, notesCall, NotesError, notesKeys, transient } from './client'

import type { NoteFields, NotesCommand, NotesScope } from './contract'

export const fieldsOf = ({ title, body, category }: NoteFields): NoteFields => ({
  title,
  body,
  category,
})

export function when(value: string) {
  return new Date(value).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
}

export async function apply(scope: NotesScope, command: NotesCommand) {
  const result = (await notesCall(scope, { kind: 'apply', operation: newOperation(command) })) as {
    rev: number | null
  }

  void queryClient.invalidateQueries({ queryKey: notesKeys.list(scope) })
  void queryClient.invalidateQueries({ queryKey: [...notesKeys.all(scope), 'search'] })

  return result
}

export function describe(error: unknown) {
  if (error instanceof NotesError && error.code === 'personal_notes_capacity')
    return t('You reached the limit of notes for this pilot.')
  if (transient(error)) return t('Not saved. Check your connection and try again.')

  return t('This change was refused. Reload and try again.')
}
