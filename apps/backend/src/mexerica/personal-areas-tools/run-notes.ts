// Find, save and update notes in Notes (MEP-983, MEPO-487).
import { randomUUID } from 'node:crypto'

import { operation as noteOperation } from '../personal-notes/model'

import { DATA_NOTE, MAX_LISTED, MAX_UNDO_BODY, opId, page, valid } from './run-shared'

import type { Run } from './run-shared'
import type { Fields as NoteFields } from '../personal-notes/model'

export const NOTES_RUN = {
  async personal_notes_find(owner, data, store) {
    const service = store.notes
    const notes = data.query
      ? await service.search(owner, data.query as string)
      : await service.list(owner)

    return {
      note: DATA_NOTE,
      notes: notes.slice(0, MAX_LISTED).map(({ id, title, category, preview, updatedAt }) => ({
        id,
        title,
        ...(category ? { category } : {}),
        preview,
        updatedAt,
      })),
      more: notes.length > MAX_LISTED,
    }
  },
  async personal_note_create(owner, data, store) {
    const id = randomUUID()
    const command = valid(noteOperation, {
      kind: 'note.create',
      id,
      opId: opId(),
      fields: { title: data.title ?? '', body: data.body, category: data.category ?? '' },
    })
    const { rev } = await store.notes.apply(owner, command)

    return {
      created: {
        area: 'notes',
        id,
        title: (data.title as string | undefined) || (data.body as string).slice(0, 80),
        open: page(owner, 'notes'),
        ...(rev ? { undo: { id, rev } } : {}),
      },
    }
  },
  async personal_note_update(owner, data, store) {
    const note = await store.notes.read(owner, data.id as string)
    const before: NoteFields = {
      title: note.title,
      body: note.body,
      category: note.category,
      color: note.color,
      pinned: note.pinned,
      archived: note.archived,
    }
    const body =
      data.append === undefined
        ? ((data.body as string | undefined) ?? note.body)
        : `${((data.body as string | undefined) ?? note.body).trimEnd()}\n\n${data.append as string}`.trimStart()
    const fields = {
      ...before,
      title: (data.title as string | undefined) ?? note.title,
      category: (data.category as string | undefined) ?? note.category,
      body,
    }
    const { rev } = await store.notes.apply(
      owner,
      valid(noteOperation, {
        kind: 'note.edit',
        id: note.id,
        baseRev: note.rev,
        opId: opId(),
        fields,
      }),
    )
    const undoable = rev !== null && note.body.length <= MAX_UNDO_BODY

    return {
      updated: {
        area: 'notes',
        id: note.id,
        title: fields.title || fields.body.slice(0, 80),
        open: page(owner, 'notes'),
        ...(undoable ? { undo: { id: note.id, rev, fields: before } } : {}),
      },
    }
  },
} satisfies Record<string, Run>
