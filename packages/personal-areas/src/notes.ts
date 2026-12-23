/** Notes: the contract shared by the Desktop window and its main process. */
export type NotesScope = { teamId: string; userId: string; server: string }
export type NoteColor =
  | ''
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'teal'
  | 'blue'
  | 'purple'
  | 'pink'
  | 'brown'
  | 'gray'
/**
 * Color, pin and archive exist only on servers that announce `noteExtras`. An app sends them
 * only to such a server, and an older app that leaves them out keeps what is saved.
 */
export type NoteExtras = { color?: NoteColor; pinned?: boolean; archived?: boolean }
export type NoteFields = { title: string; body: string; category: string } & NoteExtras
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
  /** Both only to a server that announces `meetingSummary`. */
  | { kind: 'summary-computer' }
  | { kind: 'summarize'; transcript: string; locale: string }
export type NotesReply = { ok: true; value: unknown } | { ok: false; status: number; code?: string }

export type PersonalNotesWindowApi = {
  mexericaPersonalNotes(scope: NotesScope, request: NotesRequest): Promise<NotesReply>
}
