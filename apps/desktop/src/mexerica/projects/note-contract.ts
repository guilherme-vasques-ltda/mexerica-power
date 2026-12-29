export type Capture = {
  post: string
  nonce: string
  expires: number
  stamp: string
  excerpt: string
}
export type NoteKind = 'note' | 'decision'
export type NoteDraft = {
  kind: NoteKind
  text: string
  capture?: Capture
  references?: { id: string; revision: number }[]
}
/** A note or decision of the project (MEP-501), as the server sends it. */
export type ProjectNote = NoteDraft & {
  id: string
  version: number
  authorId: string
  updatedAt: string
  forgottenAt: string | null
  canManage: boolean
  structured?: boolean
  source?: { sessionId: string; messageId: string; messageIndex: number; edited: boolean }
  contentRevision?: number
}
export const NOTE_LIMITS = { note: 800, decision: 500, perKind: 24 } as const

function references(value: NoteDraft['references']) {
  if (!Array.isArray(value) || value.length > 47) throw new Error('Invalid references')

  return value.map(({ id, revision }) => {
    if (typeof id !== 'string' || !Number.isSafeInteger(revision) || revision < 1)
      throw new Error('Invalid reference')

    return { id, revision }
  })
}

export function checkedNote(value: unknown): NoteDraft {
  const note = value as Partial<NoteDraft> | null
  const text = typeof note?.text === 'string' ? note.text.trim() : ''

  if (
    (note?.kind !== 'note' && note?.kind !== 'decision') ||
    !text ||
    text.length > NOTE_LIMITS[note.kind]
  )
    throw new Error('Invalid note')

  return {
    kind: note.kind,
    text,
    ...(note.capture ? { capture: note.capture } : {}),
    ...(note.references !== undefined ? { references: references(note.references) } : {}),
  }
}

export function parseNotes(value: unknown): ProjectNote[] {
  const items = (value as { items?: unknown } | null)?.items

  return (Array.isArray(items) ? items : []).flatMap((item: unknown) => {
    const n = item as Partial<ProjectNote> | null

    if (
      !n ||
      typeof n.id !== 'string' ||
      (n.kind !== 'note' && n.kind !== 'decision') ||
      typeof n.text !== 'string' ||
      typeof n.version !== 'number'
    )
      return []

    return [
      {
        id: n.id,
        ...(n.source ? { source: n.source } : {}),
        ...(typeof n.contentRevision === 'number'
          ? { contentRevision: n.contentRevision, references: references(n.references) }
          : {}),
        kind: n.kind,
        text: n.text,
        version: n.version,
        authorId: typeof n.authorId === 'string' ? n.authorId : '',
        updatedAt: typeof n.updatedAt === 'string' ? n.updatedAt : '',
        forgottenAt: typeof n.forgottenAt === 'string' ? n.forgottenAt : null,
        canManage: n.canManage === true,
        ...(n.structured === true ? { structured: true } : {}),
      },
    ]
  })
}
