// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Find, save and update notes in Notes (MEP-983, MEPO-487).
import { randomUUID } from 'node:crypto'

import { AUTO_TAG, classifyCapture } from '../memory-control/capture-rule'
import { canonicalReviewText } from '../memory-control/review-policy'
import { gone, operation as noteOperation } from '../personal-notes/model'

import { noteExcerpt, notePatterns } from './note-search'
import {
  DATA_NOTE,
  MAX_UNDO_BODY,
  opId,
  page,
  saved,
  SAVED,
  SUGGESTED,
  suggestion,
  valid,
} from './run-shared'
import { secretIn } from './secrets'

import type { Owner } from './gate'
import type { Change, Run, Services } from './run-shared'
import type { Fields as NoteFields } from '../personal-notes/model'

const NOTE_LIMIT = 5
const READ_LIMIT = 20_000

/** One active note of the owner with its whole text. An archived one answers like a missing one. */
async function readWhole(owner: Owner, id: string, store: Services) {
  const { title, category, body, archived, updatedAt } = await store.notes.read(owner, id)

  if (archived) return gone()
  if (await secretIn([title, category, body]))
    return { note: DATA_NOTE, notes: [], more: false, incomplete: true }
  const chars = Array.from(body)

  return {
    note: DATA_NOTE,
    notes: [
      {
        id,
        title,
        ...(category ? { category } : {}),
        body: chars.slice(0, READ_LIMIT).join(''),
        ...(chars.length > READ_LIMIT ? { clipped: true } : {}),
        updatedAt,
      },
    ],
    more: false,
  }
}

export const NOTES_RUN = {
  async personal_notes_find(owner, data, store) {
    if (data.id) return readWhole(owner, data.id as string, store)

    const query = (data.query as string | undefined)?.trim() ?? ''
    const patterns = notePatterns(query)
    const found = await store.notes.search(owner, query, { patterns, limit: NOTE_LIMIT + 1 })
    const notes = []
    let hidden = false

    for (const { id, title, category, body, updatedAt } of found.slice(0, NOTE_LIMIT)) {
      if (await secretIn([title, category, body])) {
        hidden = true
        continue
      }
      notes.push({
        id,
        title,
        ...(category ? { category } : {}),
        ...(query && body ? noteExcerpt(body, patterns, title, category) : {}),
        updatedAt,
      })
    }

    return {
      note: DATA_NOTE,
      notes,
      more: found.length > NOTE_LIMIT,
      ...(hidden ? { incomplete: true } : {}),
    }
  },
  async personal_note_create(owner, data, store, from) {
    const id = randomUUID()
    const command = valid(noteOperation, {
      kind: 'note.create',
      id,
      opId: opId(),
      fields: { title: data.title ?? '', body: data.body, category: data.category ?? '' },
    })
    const title = (data.title as string | undefined) || (data.body as string).slice(0, 80)

    if (!from?.autosave) {
      const { opId: _, ...op } = command

      return { note: SUGGESTED, proposed: suggestion('notes', title, page(owner, 'notes'), op) }
    }
    // A personal tool can repeat the decision captured before model output.
    // Only reuse a complete matching body. A different body is another note.
    const body = data.body as string

    if (from.sessionId && !from.approved && classifyCapture(body)?.area === 'notes') {
      const duplicate = (await store.notes.list(owner)).find(
        (row) =>
          canonicalReviewText(row.preview.split('\n')[0] ?? '') === canonicalReviewText(body),
      )

      if (duplicate) {
        const existing = await store.notes.read(owner, duplicate.id)
        const content = existing.body.split('\n\n')[0] ?? ''

        if (
          canonicalReviewText(content) === canonicalReviewText(body) &&
          existing.category === AUTO_TAG &&
          existing.body.startsWith(content + '\n\n' + AUTO_TAG + ' · ')
        )
          return { existing: { area: 'notes', id: duplicate.id, open: page(owner, 'notes') } }
      }
    }

    const { rev, acted } = await saved(
      from,
      { kind: 'note', title, target: id },
      async () => (await store.notes.apply(owner, command)).rev,
    )

    return {
      note: SAVED,
      created: {
        area: 'notes',
        id,
        title,
        open: page(owner, 'notes'),
        ...(rev ? { undo: { id, rev } } : {}),
        ...acted,
      },
    }
  },
  async personal_note_update(owner, data, store, from) {
    const note = await store.notes.read(owner, data.id as string)
    const before: NoteFields = {
      title: note.title,
      body: note.body,
      category: note.category,
      color: note.color,
      pinned: note.pinned,
      archived: note.archived,
    }
    const asked = {
      ...(data.title !== undefined ? { title: data.title as string } : {}),
      ...(data.category !== undefined ? { category: data.category as string } : {}),
      ...(data.body !== undefined ? { body: data.body as string } : {}),
    }
    const withAppend = (body: string) =>
      data.append === undefined ? body : `${body.trimEnd()}\n\n${data.append as string}`.trimStart()
    const wanted = { ...before, ...asked, body: withAppend(asked.body ?? note.body) }
    const open = page(owner, 'notes')
    const title = note.title || note.body.slice(0, 80)
    const edit = (baseRev: number, fields: NoteFields) =>
      valid(noteOperation, { kind: 'note.edit', id: note.id, baseRev, opId: opId(), fields })

    if (!from?.autosave) {
      const { opId: _, ...op } = edit(note.rev, wanted)

      return { note: SUGGESTED, proposed: suggestion('notes', title, open, op) }
    }
    // Adding text is automatic; replacing what is saved waits for the person, and the old text
    // stays, unless the replacement can be undone and the person lets it run.
    const replaces = replaced(before, asked)
    const alone = from.replace === true && note.body.length <= MAX_UNDO_BODY
    const changes = alone ? [] : replaces
    const keptBody = changes.some(({ field }) => field === 'body')
    const kept = Object.fromEntries(
      changes.map(({ field }) => [field, before[field as keyof typeof asked]]),
    )
    const fields = { ...wanted, ...kept, body: keptBody ? withAppend(note.body) : wanted.body }
    const wrote = JSON.stringify(fields) !== JSON.stringify(before)
    const { rev, acted } = wrote
      ? await saved(
          from,
          {
            kind: 'note',
            title: title.trim() || fields.title || fields.body.slice(0, 80),
            target: note.id,
            before,
            ...(alone && replaces.length ? { changes: replaces, strict: true } : {}),
          },
          async () => (await store.notes.apply(owner, edit(note.rev, fields))).rev,
        )
      : { rev: note.rev, acted: {} }
    const undoable = wrote && rev !== null && note.body.length <= MAX_UNDO_BODY
    const pending =
      changes.length && rev !== null
        ? (() => {
            const { opId: _, ...op } = edit(rev, { ...fields, ...asked, body: wanted.body })

            return { note: SUGGESTED, proposed: suggestion('notes', title, open, op, changes) }
          })()
        : {}

    return {
      ...(wrote
        ? {
            updated: {
              area: 'notes',
              id: note.id,
              title: fields.title || fields.body.slice(0, 80),
              open,
              ...(undoable ? { undo: { id: note.id, rev, fields: before } } : {}),
              ...(alone && replaces.length ? { changes: replaces } : {}),
              ...acted,
            },
          }
        : {}),
      ...pending,
    }
  },
} satisfies Record<string, Run>

/** Title and category are replaced when they differ; a body is replaced unless it keeps the old text. */
function replaced(
  before: NoteFields,
  asked: { title?: string; category?: string; body?: string },
): Change[] {
  return (['title', 'category', 'body'] as const).flatMap((field) => {
    const saved = before[field]
    const next = asked[field]

    if (next === undefined || !saved.trim()) return []
    const keeps = field === 'body' ? next.includes(saved.trim()) : saved.trim() === next.trim()

    return keeps ? [] : [{ field, from: saved.slice(0, 200), to: next.slice(0, 200) }]
  })
}
