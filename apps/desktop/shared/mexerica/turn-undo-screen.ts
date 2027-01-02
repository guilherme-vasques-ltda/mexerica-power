// What the screen and this computer say to each other about undoing a round (MEP-1305). Never a
// path outside the folder, never a file's content: the name inside the folder, sizes and times.

/** Why a file is not put back, each written out on screen. */
export const UNDO_REASONS = [
  'changed_later_turn',
  'changed_outside',
  'overlapped',
  'too_big',
  'no_copy',
  'no_room',
  'link_or_special',
  'hardlink',
  'path_taken',
  'folder_changed',
  'copy_damaged',
  'in_use',
  'no_permission',
  'disk_full',
  'expired',
  'too_many',
  'bot_resumed',
  'no_trash',
  'secret',
] as const

export type UndoReason = (typeof UNDO_REASONS)[number]

export type UndoChange = 'created' | 'modified' | 'deleted'

/** One round of a conversation kept on this computer. */
export type UndoTurn = {
  checkpointId: string
  turnKey: string
  startedAt: number
  endedAt: number
  created: number
  modified: number
  deleted: number
  /** Changes past the most a round keeps. */
  more: number
  /** Every file it changed is back already. */
  undone: boolean
}

export type UndoItem = {
  checkpointId: string
  rel: string
  change: UndoChange
  reason?: UndoReason
  /** When the later round that changed it ended, for `changed_later_turn`. */
  laterAt?: number
  beforeSize?: number
  afterSize?: number
}

export type RemoteHistory = { teamId: string; runtimeId: string }
export type UndoPreview = {
  canCopy?: boolean
  ticket?: string
  turns: UndoTurn[]
  restorable: UndoItem[]
  skipped: UndoItem[]
}

/** Why nothing may be undone now. */
export type UndoBlock = 'active' | 'unknown' | 'undoing' | 'off'

export type UndoOutcome =
  | { ok: true; restored: UndoItem[]; skipped: UndoItem[]; stopped: boolean }
  | { ok: false; block: UndoBlock }

export type UndoSettings = { keep: boolean; usedBytes: number }

export type CheckpointsRequest =
  | { kind: 'list'; sessionId: string }
  | { kind: 'preview'; remote?: RemoteHistory; sessionId: string; checkpointIds?: string[] }
  | {
      kind: 'restore'
      remote?: RemoteHistory
      ticket?: string
      sessionId: string
      checkpointIds: string[]
      rels?: string[]
    }
  | { kind: 'copy'; remote: RemoteHistory; sessionId: string; ticket: string; rels: string[] }
  | { kind: 'settings' }
  | { kind: 'setKeep'; keep: boolean }
  | { kind: 'erase' }

export const CHECKPOINTS_CHANNEL = 'mexerica:checkpoints'

export type CheckpointsReply<K extends CheckpointsRequest['kind']> = K extends 'list'
  ? UndoTurn[]
  : K extends 'preview'
    ? UndoPreview
    : K extends 'copy'
      ? { ok: true; archive: string }
      : K extends 'restore'
        ? UndoOutcome
        : K extends 'erase'
          ? { erased: boolean }
          : UndoSettings

/** The bridge the screen calls; missing where the app has no copies of rounds. */
export type CheckpointsWindowApi = {
  mexericaCheckpoints?: <R extends CheckpointsRequest>(
    request: R,
  ) => Promise<CheckpointsReply<R['kind']> | null>
}
