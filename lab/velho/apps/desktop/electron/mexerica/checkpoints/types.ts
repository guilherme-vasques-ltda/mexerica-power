// What a round leaves on this computer (MEP-1305). Paths are relative to the folder, with `/`.

export type EntryKind = 'file' | 'dir' | 'link' | 'other'

export type Entry = {
  kind: EntryKind
  size: number
  mtimeMs: number
  ctimeMs: number
  dev: number
  ino: number
  mode: number
  nlink: number
}

export type SkipReason =
  | 'too_big'
  | 'no_copy'
  | 'no_room'
  | 'link_or_special'
  | 'hardlink'
  | 'overlapped'
  | 'too_many'
  | 'no_permission'
  | 'secret'

/**
 * One scanned entry, with the copy of its content when there is one. `settled`: its times were
 * already old when that content was read, so any later write shows in them.
 */
export type IndexEntry = Entry & { hash?: string; settled?: true; skip?: SkipReason }
export type FolderIndex = Record<string, IndexEntry>

export type Scan = { entries: Record<string, Entry>; partial: boolean }

export type ChangeKind = 'created' | 'modified' | 'deleted'

export type ChangedFile = {
  rel: string
  change: ChangeKind
  before: string | null
  after: string | null
  size: number
  mode: number
  skip: SkipReason | null
}

export type TurnFlag = 'incomplete' | 'partial' | 'overlapped' | 'loose' | 'too_many'

export type CheckpointRecord = {
  v: 1
  id: string
  teamId: string
  sessionId: string
  turnKey: string
  startedAt: number
  endedAt: number
  flags: TurnFlag[]
  files: ChangedFile[]
  more: number
  dirs: Record<string, { dev: number; ino: number }>
  restored: { rel: string; at: number; current: string | null }[]
}

/** A folder accepted for a round, and where its copies live. */
export type Folder = { root: string; identity: string; vault: string }

export type TurnInfo = { teamId: string; sessionId: string; turnKey: string }
