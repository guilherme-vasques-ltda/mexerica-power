export const PERSONAL_NOTES_PAGE = 'team.personalNotes'
export const MAX_BODY = 100_000

export type NotesScope = { teamId: string; userId: string; server: string }
export type NoteFields = { title: string; body: string; category: string }
export type Note = NoteFields & { id: string; rev: number; createdAt: string; updatedAt: string }
export type NoteSummary = Omit<Note, 'body'> & { preview: string }
export type NotesCommand =
  | { kind: 'note.create'; id: string; fields: NoteFields }
  | { kind: 'note.edit'; id: string; baseRev: number; fields: NoteFields }
  | { kind: 'note.delete'; id: string; baseRev: number }
export type NotesOperation = NotesCommand & { opId: string }
export type NotesRequest =
  | { kind: 'capability' | 'list' }
  | { kind: 'read'; id: string }
  | { kind: 'search'; query: string }
  | { kind: 'apply'; operation: NotesOperation }
export type NotesReply = { ok: true; value: unknown } | { ok: false; status: number; code?: string }

export type PersonalNotesWindowApi = {
  mexericaPersonalNotes(scope: NotesScope, request: NotesRequest): Promise<NotesReply>
}
