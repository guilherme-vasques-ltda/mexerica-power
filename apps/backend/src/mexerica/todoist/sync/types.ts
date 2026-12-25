import type { ObjectId } from 'mongodb'

/** What the two sides have in common and keep equal. Everything else stays where it is. */
export const SYNC_FIELDS = ['title', 'notes', 'priority', 'due'] as const
export type SyncField = (typeof SYNC_FIELDS)[number]

export type SyncSide = 'mexerica' | 'todoist'

/** Hashes of the last values equal on both sides; a field missing here was never equal. */
export type SyncBase = Partial<Record<SyncField, string>>

export type SyncConflict = {
  field: SyncField
  mexerica: string
  todoist: string
  /** Names these two versions, so an answer about older ones is refused. */
  token: string
}

/** Why a task on one side has no partner, or why a pair waits. */
export type HeldReason = 'repeats' | 'subtask' | 'appointment' | 'too_long' | 'date' | 'refused'

export type EndedReason =
  'mexerica_deleted' | 'mexerica_moved' | 'todoist_deleted' | 'todoist_moved'

/** One task on both sides. Only ids and hashes are kept, except the versions of a conflict. */
export type SyncPair = {
  id: string
  /**
   * `creating_*`: written down before the other side is asked to create, so a lost answer never
   * creates twice. `ended`: one side is gone; the other stays and is not copied back.
   */
  state: 'creating_mexerica' | 'creating_todoist' | 'linked' | 'ended'
  localId: string
  remoteId: string | null
  base: SyncBase
  /** Whether the last equal state was completed. */
  done: boolean
  /** The ids of the Todoist command that creates the task. */
  create?: { uuid: string; tempId: string; at: Date }
  conflicts?: SyncConflict[]
  ended?: EndedReason
  /** Hash of the local version Todoist refused; not sent again until it changes. */
  refused?: string
}

export type SyncHeld = { side: SyncSide; title: string; reason: HeldReason }

export type SyncProblem =
  | 'reconnect'
  | 'project_missing'
  | 'project_shared'
  | 'list_missing'
  | 'tasks_off'
  | 'full'
  | 'failed'

/** One Todoist project kept equal to one list of My tasks, for one person in one team. */
export type SyncLink = {
  _id: ObjectId
  teamId: string
  userId: string
  membership: number
  /** The Todoist account it was made with; another one never takes its place. */
  subject: string
  project: { id: string; name: string }
  listId: string
  state: 'active' | 'paused'
  problem: SyncProblem | null
  pairs: SyncPair[]
  held: SyncHeld[]
  lease?: { id: string; until: Date }
  failures: number
  nextAt: Date
  syncedAt: Date | null
  createdAt: Date
}
