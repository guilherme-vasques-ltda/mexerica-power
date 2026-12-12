export type DriveScope = 'personal' | 'team' | 'group' | 'bot'
export type DriveTarget = { scope: DriveScope; ref?: string }
export type DriveGrant = { kind: 'user' | 'bot'; id: string; role: 'reader' | 'editor' }
export type DriveEntry = DriveTarget & {
  id: string
  title: string
  folder: string
  version: number
  updatedAt: string
  ownerId: string
  template: boolean
  publishedVersion?: number
  archived: boolean
  /** The group's owner left the team: read-only until its documents move to the team owner. */
  payerLeft?: boolean
  canEdit: boolean
  canManage: boolean
  canPublish: boolean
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
export type DriveDoc = DriveEntry & {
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
}
export type DriveAction =
  | {
      action: 'edit'
      automatic?: boolean
      title: string
      content: string
      folder: string
      template: boolean
    }
  | { action: 'comment'; text: string; quote?: string }
  | { action: 'share'; expectedSequence: number; grants: DriveGrant[] }
  | { expectedSequence: number; action: 'publish' | 'unpublish' | 'archive' | 'restore' }
export type DriveChoice = { id: string; name: string }
export type DriveChoices = { bots: DriveChoice[]; users: DriveChoice[]; groups: DriveChoice[] }
