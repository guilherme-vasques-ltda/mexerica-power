// What the person does from the chat line of a Notes or People save (MEPO-487), through the same
// calls the areas' own pages make, with their own session: confirm a save that waits for them, or
// undo one (a new entry is removed, an update goes back to what it was). If the entry changed in
// the meantime, nothing is touched and the person opens it instead.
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

import type { NotesCommand } from '../personal-notes/contract'
import type { PeopleCommand } from '../personal-people/contract'
import type { CreatedItem } from './created-item'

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

async function apply(item: CreatedItem, userId: string, command: object): Promise<UndoResult> {
  const teamId = teamOf(item.open)

  if (!teamId || !userId || item.area === 'tasks') return 'failed'
  try {
    if (item.area === 'notes') {
      const scope = notesScope(teamId, userId)

      await notesCall(scope, {
        kind: 'apply',
        operation: noteOperation(command as NotesCommand),
      })
      await queryClient.invalidateQueries({ queryKey: notesKeys.all(scope) })
    } else {
      const scope = peopleScope(teamId, userId)

      await peopleCall(scope, {
        kind: 'apply',
        operation: personOperation(command as PeopleCommand),
      })
      await queryClient.invalidateQueries({ queryKey: peopleKeys.all(scope) })
    }

    return 'done'
  } catch (error) {
    return conflict(error) ? 'changed' : 'failed'
  }
}

export function undoSave(item: CreatedItem, userId: string): Promise<UndoResult> {
  const undo = item.undo

  if (!undo) return Promise.resolve('failed')
  const kind = item.area === 'notes' ? 'note' : 'person'

  return apply(
    item,
    userId,
    undo.fields
      ? { kind: `${kind}.edit`, id: undo.id, baseRev: undo.rev, fields: undo.fields }
      : { kind: `${kind}.delete`, id: undo.id, baseRev: undo.rev },
  )
}

/** The person's own click is the confirmation: the server never saved this on its own. */
export function confirmSave(item: CreatedItem, userId: string): Promise<UndoResult> {
  return item.proposal ? apply(item, userId, item.proposal.op) : Promise.resolve('failed')
}
