import { t, locale } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { toast } from '../../components/ui/toast'

import { newOperation, notesCall, NotesError, notesKeys, transient } from './client'

import type { NoteFields, NotesCommand, NotesOperation, NotesScope } from './contract'
import type { SaveResult } from './saver'

/** Color, pin and archive travel only when the server gave them, so an older one never sees them. */
export const fieldsOf = ({
  title,
  body,
  category,
  color,
  pinned,
  archived,
}: NoteFields): NoteFields => ({
  title,
  body,
  category,
  ...(color === undefined ? {} : { color }),
  ...(pinned === undefined ? {} : { pinned }),
  ...(archived === undefined ? {} : { archived }),
})

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

/** "hoje, 22:40", "ontem, 09:15", "19 de dez., 22:40" or, from another year, "19 de dez. de 2025". */
export function when(value: string, now = new Date()) {
  const date = new Date(value)
  const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000)

  if (days === 0 || days === 1) {
    const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-days, 'day')

    return `${relative}, ${time}`
  }
  if (date.getFullYear() === now.getFullYear())
    return date.toLocaleString(locale, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    })

  return date.toLocaleDateString(locale, { dateStyle: 'medium' })
}

export function apply(scope: NotesScope, command: NotesCommand) {
  return applyOperation(scope, newOperation(command))
}

/** Sends one prepared operation; sending it again after a failure is answered once. */
export async function applyOperation(scope: NotesScope, operation: NotesOperation) {
  const result = (await notesCall(scope, { kind: 'apply', operation })) as { rev: number | null }

  void queryClient.invalidateQueries({ queryKey: notesKeys.list(scope) })
  void queryClient.invalidateQueries({ queryKey: [...notesKeys.all(scope), 'search'] })

  return result
}

export const blocked = (error: unknown) =>
  error instanceof NotesError && error.code === 'personal_notes_blocked'

export function describe(error: unknown) {
  if (blocked(error))
    return t('No connection. Your changes stay here and saving waits until it is back.')
  if (error instanceof NotesError && error.code === 'personal_notes_capacity')
    return t('You reached the limit of notes for this pilot.')
  if (transient(error)) return t('Not saved. Check your connection and try again.')

  return t('This change was refused. Reload and try again.')
}

/** One save of a note's text. Its answer depends only on the server, never on an open editor. */
export async function saveNote(
  scope: NotesScope,
  id: string,
  fields: NoteFields,
  baseRev: number,
  opId: string,
): Promise<SaveResult> {
  try {
    const { rev } = await applyOperation(scope, {
      kind: 'note.edit',
      id,
      baseRev,
      fields,
      opId,
    })

    return { kind: 'saved', rev: rev ?? baseRev }
  } catch (error) {
    if (blocked(error)) return { kind: 'blocked' }
    if (error instanceof NotesError && error.code === 'personal_notes_conflict')
      return { kind: 'conflict' }
    if (error instanceof NotesError && error.code === 'personal_notes_gone') {
      toast.error(
        t('This note was deleted elsewhere'),
        t('Your text is still on screen. Copy it before leaving.'),
      )

      return { kind: 'gone' }
    }
    if (!transient(error)) toast.error(t('Not saved'), describe(error))

    return { kind: transient(error) ? 'failed' : 'refused' }
  }
}
