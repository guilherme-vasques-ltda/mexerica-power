// What an Agent of a shared project prepared on this computer, and what of it the person takes
// (MEP-2716). All of it stays on this computer: the server never hears of it.

export type ProjectChange = {
  /** `<repository>/<path>` */
  key: string
  kind: 'new' | 'changed'
  before: string | null
  after: string | null
  /** What the yes repeats: the file as shown, new and original. */
  shown: string | null
  original: string | null
  /** The file changed while the request waited: it cannot be saved. */
  stale: boolean
  warnings: ('runs' | 'hidden')[]
}

export type ProjectRequest = { messageId: string; changes: ProjectChange[] }

/** Why a saved file cannot go into the person's folder as it stands. */
export type BringRefusal = 'unsaved' | 'changed' | 'unsafe' | 'swapped'

export type BringFile = {
  key: string
  before: string | null
  after: string
  shown: string
  warnings: ('runs' | 'hidden')[]
  refusal?: BringRefusal
}

export type BringList = {
  files: BringFile[]
  /** Each repository's folder here, as the person may read it. */
  folders: Record<string, string>
}

export type ProjectWritesOperation =
  | { kind: 'projectWrites'; projectId: string; messageIds: string[] }
  | {
      kind: 'saveProjectWrites'
      projectId: string
      messageId: string
      chosen: { key: string; shown: string | null; original: string | null }[]
    }
  | { kind: 'refuseProjectWrites'; projectId: string; messageId: string }
  | { kind: 'projectBring'; projectId: string }
  | { kind: 'bringProjectFiles'; projectId: string; chosen: { key: string; shown: string }[] }
  | { kind: 'openProjectCopy'; projectId: string }

const KINDS = new Set([
  'projectWrites',
  'saveProjectWrites',
  'refuseProjectWrites',
  'projectBring',
  'bringProjectFiles',
  'openProjectCopy',
])

export const isWritesOperation = (
  op: { kind?: unknown } | null | undefined,
): op is ProjectWritesOperation => typeof op?.kind === 'string' && KINDS.has(op.kind)
