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
  /** The group's owner left the team: read-only until its documents move to the team owner. */
  payerLeft?: boolean
  /** The team owner sees a group whose owner left by its title alone until moving it. */
  titleOnly?: boolean
  canEdit: boolean
  canManage: boolean
  canPublish: boolean
  /** The reader pays for the document and may move its files to their place (MEP-427). */
  canMove?: boolean
  /** How many old copies a move left, until the payer confirms their removal. */
  leftovers?: number
}
export type DriveVersion = { version: number; title: string; author: string; createdAt: string }
export type DriveComment = {
  id: string
  version: number
  author: string
  text: string
  quote?: string
  createdAt: string
  /** Its text is on a computer that is off, or could not be read now (MEP-427). */
  unavailable?: boolean
}
/** Where the open revision is kept: the payer's own bucket, a computer, the operator's or this server's. */
export type DrivePlace = 'own' | 'computer' | 'operator' | 'server'
export type DriveHost = { id: string; label: string; state: 'ready' | 'outdated' | 'off' }
export type DriveDoc = DriveEntry & {
  place?: DrivePlace
  placeLabel?: string
  /** The computer is the reader's own. */
  placeMine?: true
  sequence?: number
  withdrawKey?: string
  content: string
  versions: DriveVersion[]
  comments: DriveComment[]
  grants: DriveGrant[]
}
export type DriveInput = DriveTarget & {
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
      automatic?: boolean
      title: string
      content: string
      folder: string
      template: boolean
    }
  | { action: 'review'; expectedSequence: number; references: WikiLink[] }
  | { action: 'comment'; text: string; quote?: string }
  | { action: 'share'; expectedSequence: number; grants: DriveGrant[] }
  | { expectedSequence: number; action: 'publish' | 'unpublish' | 'archive' | 'restore' }
export type DriveChoice = { id: string; name: string }
export type DriveChoices = { bots: DriveChoice[]; users: DriveChoice[]; groups: DriveChoice[] }
