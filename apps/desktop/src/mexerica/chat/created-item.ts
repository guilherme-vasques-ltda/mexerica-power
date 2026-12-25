// What a personal area tool created or updated, read from its result (MEP-983, MEPO-487): the chat
// shows one line with what was saved, a way to open it and, when the server sent what it needs, to
// undo it. Never the raw result.
import { actedOf, changesOf } from '../act-alone/acted.ts'

import { objectOf, payloadOf } from './tool-payload.ts'

import type { Acted } from '../act-alone/acted.ts'
import type { Change } from '../act-alone/types.ts'

export type SaveUndo = { id: string; rev: number; fields?: Record<string, unknown> }
/**
 * A save waiting for the person: nothing is written until they confirm it here, through their own
 * session. Only a create or an edit of a note or contact, never a removal.
 */
export type SaveProposal = {
  op: {
    kind: 'person.create' | 'person.edit' | 'note.create' | 'note.edit'
    id: string
    baseRev?: number
    fields: Record<string, unknown>
  }
  changes?: Change[]
}
export type CreatedItem = {
  area: 'tasks' | 'people' | 'notes'
  title: string
  updated?: boolean
  /** Nothing saved yet: the line only offers the proposal. */
  pending?: boolean
  proposal?: SaveProposal
  due?: { date: string; time?: string }
  open?: string
  undo?: SaveUndo
  /** The action on the server's record: its undo is remembered after a reload (MEP-1707). */
  acted?: Acted
  /** What was replaced without asking. */
  changes?: Change[]
}

const TOOL = /(?:^|__|: )personal_(?:task|person|note)_(?:create|update)$/u
const KINDS: Record<string, readonly string[]> = {
  people: ['person.create', 'person.edit'],
  notes: ['note.create', 'note.edit'],
}
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu
const AREAS = new Set(['tasks', 'people', 'notes'])
const PAGE = /^\/teams\/[^/?#]+\/(?:personal-tasks|people|notes)$/u

function dueOf(value: unknown): CreatedItem['due'] {
  const due = objectOf(value)

  if (typeof due?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(due.date)) return
  const time =
    typeof due.time === 'string' && /^\d{2}:\d{2}$/u.test(due.time) ? due.time : undefined

  return time ? { date: due.date, time } : { date: due.date }
}

/** Undo for a person's own notes and contacts; a task is undone in My tasks. */
function undoOf(value: unknown, area: string, updated: boolean): SaveUndo | undefined {
  const undo = objectOf(value)

  if (area === 'tasks' || typeof undo?.id !== 'string' || !UUID.test(undo.id)) return
  if (typeof undo.rev !== 'number' || !Number.isSafeInteger(undo.rev) || undo.rev < 1) return
  const fields = objectOf(undo.fields)

  if (updated && !fields) return

  return { id: undo.id, rev: undo.rev, ...(updated && fields ? { fields } : {}) }
}

function proposalOf(value: unknown, area: string): SaveProposal | undefined {
  const op = objectOf(objectOf(value)?.op)
  const fields = objectOf(op?.fields)
  const kind = op?.kind

  if (typeof kind !== 'string' || !KINDS[area]?.includes(kind) || !fields) return
  if (typeof op?.id !== 'string' || !UUID.test(op.id)) return
  const edit = kind.endsWith('.edit')
  const baseRev = op.baseRev

  if (edit && (typeof baseRev !== 'number' || !Number.isSafeInteger(baseRev) || baseRev < 1)) return
  const changes = changesOf(objectOf(value)?.changes)

  return {
    op: {
      kind: kind as SaveProposal['op']['kind'],
      id: op.id,
      ...(edit ? { baseRev: baseRev as number } : {}),
      fields,
    },
    ...(changes ? { changes } : {}),
  }
}

function headOf(value: Record<string, unknown> | undefined) {
  const area = value?.area
  const title = value?.title

  if (typeof area !== 'string' || !AREAS.has(area)) return null
  if (typeof title !== 'string' || !title.trim() || title.length > 300) return null
  const open = typeof value?.open === 'string' && PAGE.test(value.open) ? value.open : undefined

  return { area: area as CreatedItem['area'], title: title.trim(), ...(open ? { open } : {}) }
}

export function readCreatedItem(toolName: string, output: unknown): CreatedItem | null {
  if (!TOOL.test(toolName)) return null
  const payload = payloadOf(output)
  const updated = toolName.endsWith('_update')
  // A task's edit arrives as `edited`: an app from before it read `updated` as a task just created.
  const created = objectOf(updated ? (payload?.updated ?? payload?.edited) : payload?.created)
  const saved = headOf(created)
  const suggested = objectOf(payload?.proposed)
  const asked = headOf(suggested)
  const proposal = asked?.open ? proposalOf(suggested, asked.area) : undefined

  if (!saved)
    return asked && proposal
      ? { ...asked, ...(updated ? { updated } : {}), pending: true, proposal }
      : null
  const due = dueOf(created?.due)
  const undo = undoOf(created?.undo, saved.area, updated)
  const acted = actedOf(created?.acted)
  const changes = changesOf(created?.changes)

  return {
    ...saved,
    ...(updated ? { updated } : {}),
    ...(due ? { due } : {}),
    ...(saved.open && undo ? { undo } : {}),
    ...(acted ? { acted } : {}),
    ...(changes ? { changes } : {}),
    ...(proposal && asked?.area === saved.area ? { proposal } : {}),
  }
}
