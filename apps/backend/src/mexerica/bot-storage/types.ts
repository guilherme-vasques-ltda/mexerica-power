// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The per-bot storage contract (MEP-180). Every record lives in collections of our own; team,
// conversation, account and message documents gain no field, so an old app or server sees
// nothing new. Names and folders live in the database; an object key is built from ids alone.
import type { EncryptedEnvelope } from '@/models/common'
import type { ClientSession } from 'mongodb'

/** A bot's private space, a group's (a channel) or the team's. */
export type StorageSpaceKind = 'bot' | 'group' | 'team' | 'personal' | 'document'

/** The fixed folders of a bot's private space. 'midias' and 'artifacts' are the
 * user-visible names for what the person sends and what the bot generates (MEP-392);
 * the older names stay valid for files already stored under them. */
export const BOT_FOLDERS = [
  'midias',
  'artifacts',
  'recebidos',
  'gerados',
  'whatsapp',
  'conversas',
  'backups',
  'exportacoes',
] as const

export type BotFolder = (typeof BOT_FOLDERS)[number]

/** Where a space's bytes go. A file records its own copy, so changing this never breaks one. */
export type StorageLocation =
  | { provider: 'local' }
  | {
      provider: 's3' | 'managed'
      connectionId?: string
      bucket: string
      region: string
      /** The operator's endpoint, for a managed file: the bucket name alone is not its place. */
      endpoint?: string
    }
  /** The computer the bot's owner runs it on: reachable only while that computer is on. */
  | { provider: 'device'; teamId: string; spaceId: string; userId: string; deviceId: string }

export type StorageSpace = {
  _id: string
  teamId: string
  kind: StorageSpaceKind
  /** The bot's or channel's sessionId, or the teamId for a team space. */
  ref: string
  /** Whose quota the space counts against. */
  payerUserId: string
  location: StorageLocation
  /** Bumped by every write that settles bytes against the payer, so those writes never overlap. */
  revision?: number
  /**
   * A document's former payers whose computer may still keep old copies after a move (MEP-427):
   * reached only to copy those files and to delete them.
   */
  formerPayers?: string[]
  /** The folders kept even while empty (MEP-1805); one with something in it needs no entry. */
  folders?: string[]
  /** When the space got its starting folders: once, so one the person removed never comes back. */
  defaultFoldersAt?: Date
  /** Exact names added by the initial seed. Existing folders with the same name stay editable. */
  systemFolders?: string[]
  createdAt: Date
  updatedAt: Date
}

export type StorageFileOrigin =
  /** A Drive revision, or the text of one comment on it (MEP-427). */
  | { kind: 'document'; staged?: true; comment?: true }
  | { kind: 'upload' }
  | { kind: 'agent'; prototypeId?: string; prototypeBotId?: string }
  | { kind: 'transfer'; transferGroupId: string; transferItemId: string }
  /** A received WhatsApp media: its message and the inbox contact's id, never the number. */
  | { kind: 'whatsapp'; messageId?: string; contactId?: string; at?: string }
  | { kind: 'export' }
  | { kind: 'backup' }
  /**
   * A file a Capy Captain delivered, saved by its person. `delivery` names that exact file of that
   * message, so it is kept once; a copy of this file never carries it.
   */
  | {
      kind: 'capy'
      captainId: string
      captainName: string
      messageId: string
      fileId: string
      version?: string
      delivery?: string
    }

/** What the app reads of a WhatsApp origin; an older one carries only the message. */
export function whatsappOriginView(origin: Extract<StorageFileOrigin, { kind: 'whatsapp' }>) {
  const { messageId, contactId, at } = origin

  return {
    ...(messageId ? { messageId } : {}),
    ...(contactId ? { contactId } : {}),
    ...(at ? { at } : {}),
  }
}

/** What the app reads of a Capy origin. */
export function capyOriginView(origin: Extract<StorageFileOrigin, { kind: 'capy' }>) {
  const { captainId, captainName, messageId, fileId, version } = origin

  return { captainId, captainName, messageId, fileId, ...(version ? { version } : {}) }
}

/** 'discarding' is an upload that never arrived, claimed by the clean-up before its bytes go. */
export type StorageFileState = 'pending' | 'uploading' | 'discarding' | 'ready' | 'unavailable'

export type StorageFile = {
  _id: string
  spaceId: string
  teamId: string
  /** A slash-separated folder inside the space, e.g. "gerados/relatorios". Never in a key. */
  folder: string
  name: string
  size: number
  contentType: string
  sha256?: string
  origin: StorageFileOrigin
  createdBy: { userId: string } | { botSessionId: string }
  location: StorageLocation
  objectKey: string
  state: StorageFileState
  /** Set while the file is in the trash; it still counts against the quota. */
  trashedAt?: Date
  purgeAfter?: Date
  safetyHeld?: true
  /** Set while the file is being deleted for good; it can no longer be restored. */
  purgingAt?: Date
  /** Room held against the payer's limit until the bytes are in or the upload is dropped. */
  reserved?: true
  /** Set once an upload's writer let its last bytes go: whether they landed is then unknown. */
  sending?: true
  /** Set by writers that mark `sending`; an upload claimed without it is of unknown outcome. */
  guarded?: true
  /** Set when the clean-up took it while pending: no writer held it, so nothing of one can land. */
  unstarted?: true
  createdAt: Date
  updatedAt: Date
}

/** Runs in the transaction that removes a deleted file's record. */
export type RemovedHook = (file: StorageFile, session: ClientSession) => Promise<void>

export type StorageConnectionService = 'r2' | 'aws' | 'b2' | 'bunny' | 'mamute' | 's3'

/** A person's or team's own bucket. The secret is sealed and never leaves the server. */
export type StorageConnection = {
  _id: string
  teamId: string
  userId: string
  service: StorageConnectionService
  bucket: string
  region: string
  endpoint?: string
  /** The last characters of the access key id, the only part an API ever shows. */
  accessKeyIdTail: string
  secret: EncryptedEnvelope
  /** 'retired' once disconnected or replaced: no new file goes there, its files still open. */
  state: 'ok' | 'reconnect' | 'retired'
  /** Bumped by every new file placed in it, so a disconnect running at the same time waits. */
  revision?: number
  /**
   * Set on every save and when it stops taking new files. A day later, its keys go if no pointer
   * and no file use it, so keys a lost race saved never stay behind.
   */
  idleSince?: Date
  createdAt: Date
  updatedAt: Date
}

/** Which connection a person's new files go to in a team; the one place that switches. */
export type StorageConnectionHead = {
  _id: string
  teamId: string
  userId: string
  connectionId: string
  updatedAt: Date
}

/**
 * Copying a payer's files in a team to where their new files go now (MEP-180 S6). 'copying' until
 * every file was tried; then the old copies wait, still in place, for the person's yes
 * ('cleaning') or stay ('copied', 'cancelled'). 'done' once no old copy is left.
 */
export type StorageMoveState = 'copying' | 'copied' | 'cancelled' | 'cleaning' | 'done'

export type StorageMove = {
  _id: string
  teamId: string
  payerUserId: string
  to: StorageLocation
  /**
   * Drive documents move too: only when `to` may keep them (MEP-427). Unset on an older move,
   * which reads as false.
   */
  documents?: boolean
  state: StorageMoveState
  /** Set while copying, so a person has one copying move per team at a time. */
  active?: true
  /** Why the move stopped by itself: its place stopped taking files. */
  reason?: 'destination_changed'
  /** What the move did, kept once its rows are gone. */
  summary?: Record<string, { files: number; bytes: number }>
  /** The files that did not move and why, kept once their rows are gone. */
  failures?: { fileId: string; reason: string }[]
  confirmedAt?: Date
  expiresAt?: Date
  createdAt: Date
  updatedAt: Date
}

/**
 * One file of a move. 'copying' holds bytes at `to`; 'moved' holds the old copy at `from`, which
 * goes only after the person's yes ('removed'). A copy that may still land somewhere it is not
 * used is a leftover, removed again once no writer of it can still publish.
 */
export type StorageMoveItemState = 'queued' | 'copying' | 'moved' | 'removed' | 'failed' | 'skipped'

export type StorageMoveItem = {
  /** `<moveId>:<fileId>`, so a file joins a move once. */
  _id: string
  moveId: string
  teamId: string
  payerUserId: string
  fileId: string
  size: number
  to: StorageLocation
  state: StorageMoveItemState
  attempt: number
  /** Where the file was when its copy began, and its key there. */
  from?: StorageLocation
  fromKey?: string
  /** The key this attempt writes; one per attempt, so two writers never share it. */
  toKey?: string
  startedAt?: Date
  beatAt?: Date
  /** A generic code; never a provider's message. */
  reason?: string
  retryAt?: Date
  leftovers?: { key: string; after: Date }[]
  updatedAt: Date
}

/** Bytes a user pays for, across every space whose payer they are, trash included. */
export type StorageUsage = { _id: string; bytes: number; reserved?: number; updatedAt: Date }

/** A user's limit, written only by an admin route or the commercial server. None means no limit. */
export type StorageQuota = {
  _id: string
  limitBytes: number
  source: 'admin' | 'commercial' | 'operator'
  updatedAt: Date
}
