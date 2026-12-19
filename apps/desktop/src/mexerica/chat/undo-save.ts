// Undoes what Berga or a Bot just saved in the person's Notes or People (MEPO-487), through the
// same calls the areas' own pages make: a new entry is removed, an update goes back to what it was.
// If the entry changed after the save, nothing is touched and the person opens it instead.
import { queryClient } from '../../lib/query/client'
import {
  notesCall,
  notesKeys,
  notesScope,
  newOperation as noteOperation,
} from '../personal-notes/client'
import {
  peopleCall,
  peopleKeys,
  peopleScope,
  newOperation as personOperation,
} from '../personal-people/client'

import type { NoteFields } from '../personal-notes/contract'
import type { PersonFields } from '../personal-people/contract'
import type { CreatedItem, SaveUndo } from './created-item'

export type UndoResult = 'done' | 'changed' | 'failed'

const TEAM = /^\/teams\/([^/?#]+)\//u

export function teamOf(open: string | undefined): string | null {
  const match = open ? TEAM.exec(open) : null

  try {
    return match?.[1] ? decodeURIComponent(match[1]) : null
  } catch {
    return null
  }
}

const conflict = (error: unknown) =>
  (error as { status?: number }).status === 409 || (error as { status?: number }).status === 404

async function notes(teamId: string, userId: string, undo: SaveUndo) {
  const scope = notesScope(teamId, userId)
  const operation = undo.fields
    ? noteOperation({
        kind: 'note.edit',
        id: undo.id,
        baseRev: undo.rev,
        fields: undo.fields as NoteFields,
      })
    : noteOperation({ kind: 'note.delete', id: undo.id, baseRev: undo.rev })

  await notesCall(scope, { kind: 'apply', operation })
  await queryClient.invalidateQueries({ queryKey: notesKeys.all(scope) })
}

async function people(teamId: string, userId: string, undo: SaveUndo) {
  const scope = peopleScope(teamId, userId)
  const operation = undo.fields
    ? personOperation({
        kind: 'person.edit',
        id: undo.id,
        baseRev: undo.rev,
        fields: undo.fields as PersonFields,
      })
    : personOperation({ kind: 'person.delete', id: undo.id, baseRev: undo.rev })

  await peopleCall(scope, { kind: 'apply', operation })
  await queryClient.invalidateQueries({ queryKey: peopleKeys.all(scope) })
}

export async function undoSave(item: CreatedItem, userId: string): Promise<UndoResult> {
  const teamId = teamOf(item.open)

  if (!item.undo || !teamId || !userId || item.area === 'tasks') return 'failed'
  try {
    await (item.area === 'notes' ? notes : people)(teamId, userId, item.undo)

    return 'done'
  } catch (error) {
    return conflict(error) ? 'changed' : 'failed'
  }
}
