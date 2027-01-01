import type { SourceWatchOperation } from './source-watch/contract'

export const DRIVE_BROWSER = 'browse:'

export const DRIVE_LINK = `${DRIVE_BROWSER}link:`
const TEAM_FOLDER = `${DRIVE_BROWSER}folder:`

/** The rail's Drive opened at a folder of the team's Drive. */
export const driveFolderFilter = (folder: string) => `${TEAM_FOLDER}${folder}`

/** What an address of the rail's Drive opens: a team folder, a document, or neither. */
export function driveBrowserIntent(filter: string): {
  documentId: string
  folder?: string
  link?: string
} {
  if (filter.startsWith(DRIVE_LINK))
    return { documentId: '', link: filter.slice(DRIVE_LINK.length) }

  return filter.startsWith(TEAM_FOLDER)
    ? { documentId: '', folder: filter.slice(TEAM_FOLDER.length) }
    : { documentId: filter.slice(DRIVE_BROWSER.length) }
}

export type DriveScope = 'personal' | 'team' | 'group' | 'bot'
export type DriveTarget = { scope: DriveScope; ref?: string }
export type DriveGrant = { kind: 'user' | 'bot'; id: string; role: 'reader' | 'editor' }
export type WikiLink = { id: string; revision: string }
export type DriveEntry = DriveTarget & {
  id: string
  title: string
  folder: string
  version: number
  updatedAt: string
  ownerId: string
  template: boolean
  publishedVersion?: number
  needsReview?: boolean
  edition?: string
  references?: WikiLink[]
  archived: boolean
  canEdit: boolean
  canManage: boolean
  canPublish: boolean
  /** The group's owner left the team: read-only until its documents move to the team owner. */
  payerLeft?: boolean
  /** The reader pays for the document and may move its files to their place. */
  canMove?: boolean
  /** How many old copies a move left, until the payer confirms their removal. */
  leftovers?: number
}
/** What ⌘K finds; `unread` is how many Wiki pages were judged by their title alone. */
export type DriveFound = {
  total: number
  unread: number
  items: Pick<DriveEntry, 'id' | 'title' | 'folder' | 'updatedAt'>[]
}
export type DriveVersion = { version: number; title: string; author: string; createdAt: string }
export type DriveComment = {
  id: string
  version: number
  author: string
  text: string
  quote?: string
  createdAt: string
}
/** Where the open revision is kept, from a server that announces `driveOwnPlace`. */
export type DrivePlace = 'own' | 'computer' | 'operator' | 'server'
export type DriveHost = { id: string; label: string; state: 'ready' | 'outdated' | 'off' }
export type DriveDoc = DriveEntry & {
  place?: DrivePlace
  /** The computer's name, when `place` is a computer. */
  placeLabel?: string
  /** The computer is the reader's own. */
  placeMine?: true
  /** Present only on the current human document view. */
  sequence?: number
  /** Wiki-only capability for a team admin to withdraw this snapshot. */
  withdrawKey?: string
  content: string
  versions: DriveVersion[]
  comments: DriveComment[]
  grants: DriveGrant[]
}
export type ApprovedSource = {
  projectId: string
  deliverableId: string
  revision: number
  receipt: string
}
export type ReviewRecord = {
  invitedAt?: string
  openedAt?: string
  source?: { title: string; revision: number; approved: boolean; edited: boolean }
}
export type DriveInput = DriveTarget & {
  approvedSource?: ApprovedSource
  capture?: import('../projects/note-contract').Capture
  title: string
  content: string
  folder: string
  template: boolean
  /** The payer's computer for their first document there, after `drive_choose_host`. */
  host?: string
  /** A uuid made once per personal copy; repeating it returns the same document. */
  copyKey?: string
}
export type DriveAction =
  | {
      action: 'edit'
      references?: WikiLink[]
      title: string
      content: string
      folder: string
      template: boolean
      automatic?: boolean
    }
  | { action: 'review'; expectedSequence: number; references: WikiLink[] }
  | { action: 'comment'; text: string; quote?: string }
  | { action: 'share'; grants: DriveGrant[]; expectedSequence: number }
  | { action: 'publish' | 'unpublish' | 'archive' | 'restore'; expectedSequence: number }
export type DriveChoice = { id: string; name: string }
export type DriveChoices = { bots: DriveChoice[]; users: DriveChoice[]; groups: DriveChoice[] }
export type EditorProps = {
  doc: DriveDoc
  teamId: string
  choices: DriveChoices
  wiki: boolean
  onChange: (doc: DriveDoc) => void
  onClose: () => void
  onAsk: (botId: string, prompt: string) => void
  /** Opens with the sharing panel, as asked from the list. */
  sharing?: boolean
}

export const MAX_DRIVE_UPLOAD = 100 * 1024 * 1024

export type DriveRecovery = { id: string; title: string } & (
  | { withdrawKey: string }
  | { version: number; sequence: number; grants: DriveGrant[]; publishedVersion?: number }
)

/** What a public link opens: the id of a file or document, or the path of a folder. */
export type LinkedItem = { kind: 'file' | 'document' | 'folder'; item: string }
/** Without `id` and `url`, the person only sees that the item is public. */
export type PublicLink = LinkedItem & { id?: string; url?: string }
export type PublicLinkInventoryItem = PublicLink & {
  name: string
  folder: string
  direct: boolean
  via: string[]
}

export type ReviewAction =
  | { action: 'invite'; version: number }
  | { action: 'revoke' | 'accept' | 'decline' | 'recover' | 'prepared'; id: string }
export type DriveRequest = ReviewRecord & {
  id: string
  documentId: string
  title: string
  version: number
  current: number
  text: string
  createdAt: string
  unavailable: boolean
  accepted?: true
}
export type DriveReview = ReviewRecord & {
  id: string
  version: number
  url: string
  expiresAt: string
}
export type ReviewDraft = ReviewRecord & {
  title: string
  version: number
  text: string
  content: string
  recoverable?: true
}

export type WikiSuggestionDraft = { title: string; text: string }
export type WikiSuggestion = WikiSuggestionDraft & {
  id: string
  expiresAt: string
  mine: boolean
  canReview: boolean
}
export type WikiSuggestionDecision =
  ({ action: 'publish' } & WikiSuggestionDraft) | { action: 'decline' | 'withdraw' }

export type DriveOperation =
  | SourceWatchOperation
  | { kind: 'wikiSuggestions' }
  | { kind: 'suggestWiki'; draft: WikiSuggestionDraft & { id: string } }
  | { kind: 'decideWikiSuggestion'; id: string; change: WikiSuggestionDecision }
  | { kind: 'review'; id: string }
  | { kind: 'reviewRequests' }
  | { kind: 'reviewAction'; id: string; change: ReviewAction }
  | { kind: 'access'; id: string; wiki: boolean }
  | { kind: 'capabilities' }
  | { kind: 'choices' }
  | { kind: 'hosts' }
  | { kind: 'list'; wiki: boolean; coverage?: boolean; query?: string }
  | { kind: 'search'; wiki: boolean; query: string }
  | { kind: 'read'; id: string; version?: number | 'wiki' }
  | { kind: 'create'; input: DriveInput }
  | { kind: 'withdraw'; id: string; withdrawKey: string }
  | { kind: 'move' | 'confirmMove'; id: string; expectedSequence: number }
  | { kind: 'change'; id: string; version: number; change: DriveAction }
  | { kind: 'files'; target: DriveTarget; folder: string }
  | { kind: 'fileInfo'; target: DriveTarget; id: string }
  | { kind: 'download'; target: DriveTarget; id: string; name: string }
  | { kind: 'trash'; target: DriveTarget }
  | { kind: 'changeFile'; target: DriveTarget; id: string; folder?: string; name?: string }
  | { kind: 'copyFile'; target: DriveTarget; id: string; folder: string }
  | { kind: 'trashFile' | 'restoreFile'; target: DriveTarget; id: string }
  | { kind: 'createFolder' | 'deleteFolder'; target: DriveTarget; folder: string }
  | { kind: 'renameFolder'; target: DriveTarget; folder: string; to: string }
  | { kind: 'publicLinks'; target: DriveTarget; inventory?: true }
  | { kind: 'createPublicLink'; target: DriveTarget; link: LinkedItem }
  | { kind: 'deletePublicLink'; target: DriveTarget; id: string }
  | { kind: 'browser' }
  | { kind: 'browserFiles'; target: DriveTarget; folder: string }
  | { kind: 'browserDocuments' }
  | {
      kind: 'upload'
      /** Who chose the file: it never goes out as another account. */
      userId: string
      target: DriveTarget
      folder: string
      name: string
      contentType: string
      bytes: ArrayBuffer
    }

export type DriveResponse =
  { ok: true; value: unknown } | { ok: false; status: number; message: string }
