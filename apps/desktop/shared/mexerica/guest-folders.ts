// External guests of a work folder, as the server's mexerica-guest-folders routes describe them
// (apps/backend/src/mexerica/guest-folders/contract.ts).
import type { ChangedFileView } from './task-changes.ts'

export type GuestRights = { content: boolean; comment: boolean; request: boolean }
export type GuestLimits = { daily: number; total: number }
export type GuestDuration = 7 | 30 | 90
export type GuestPreset = 'view' | 'comment' | 'collaborate'

export const GUEST_PRESETS: Record<GuestPreset, GuestRights> = {
  view: { content: true, comment: false, request: false },
  comment: { content: true, comment: true, request: false },
  collaborate: { content: true, comment: true, request: true },
}
export const GUEST_DEFAULT_LIMITS: GuestLimits = { daily: 20, total: 200 }
export const GUEST_LIMIT_MAX: GuestLimits = { daily: 200, total: 2000 }
export const GUEST_NAME_MAX = 80

export type Guest = {
  id: string
  name: string
  rights: GuestRights
  limits: GuestLimits
  used: { day: string; today: number; total: number }
  expiresAt: string
  revokedAt?: string
  enteredAt?: string
}
export type GuestMessage = {
  id: string
  shareId: string
  guestName: string
  kind: 'comment' | 'request'
  text: string
  sentAt: string
}
export type GuestActivity = {
  id: string
  guestName?: string
  by: 'guest' | 'owner'
  action: string
  path?: string
  lastAt: string
  count: number
}
export type GuestFolder = {
  version: { publishedAt: string; files: number } | null
  guests: Guest[]
  messages: GuestMessage[]
  activity: GuestActivity[]
}

export type GuestInvite = {
  name: string
  rights: GuestRights
  limits: GuestLimits
  durationDays: GuestDuration
}
export type GuestChange = {
  rights?: GuestRights
  limits?: Partial<GuestLimits>
  durationDays?: GuestDuration
  renewLink?: true
}

/** What would leave this computer, and how much was left out for safety. */
export type GuestPreview =
  | {
      state: 'ready'
      files: ChangedFileView[]
      hidden: number
      omittedFiles: number
      digest: string
    }
  | { state: 'unavailable'; reason: 'missing' | 'no-base' | 'busy' }
  /** The copy no longer belongs to the conversation the window shows. */
  | { state: 'changed' }
export type GuestPublished = { state: 'published'; hiddenPaths: string[] } | { state: 'changed' }

export type GuestFoldersWindowApi = {
  mexericaGuestFoldersOffered(teamId: string): Promise<boolean>
  mexericaGuestFolder(teamId: string, sessionId: string): Promise<GuestFolder>
  mexericaInviteGuest(
    teamId: string,
    sessionId: string,
    invite: GuestInvite,
  ): Promise<{ guest: Guest; url: string }>
  mexericaUpdateGuest(
    teamId: string,
    sessionId: string,
    guestId: string,
    change: GuestChange,
  ): Promise<{ guest: Guest; url?: string }>
  mexericaRevokeGuest(teamId: string, sessionId: string, guestId: string): Promise<void>
}

export const guestFoldersPath = (teamId: string, rest = '') =>
  `/teams/${encodeURIComponent(teamId)}/mexerica-guest-folders${rest}`

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)
const count = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined
const list = (value: unknown) => {
  if (!Array.isArray(value)) throw new Error('Unreadable guest folder')

  return value as unknown[]
}

/** A guest this app cannot read is an error: leaving it out would hide an access still open. */
export function parseGuest(value: unknown): Guest {
  if (!isObject(value)) throw new Error('Unreadable guest')
  const rights = isObject(value.rights) ? value.rights : {}
  const limits = isObject(value.limits) ? value.limits : {}
  const used = isObject(value.used) ? value.used : {}
  const id = text(value.id)
  const name = text(value.name)
  const expiresAt = text(value.expiresAt)
  const daily = count(limits.daily)
  const total = count(limits.total)

  if (!id || !name || !expiresAt || daily === undefined || total === undefined)
    throw new Error('Unreadable guest')

  return {
    id,
    name,
    expiresAt,
    rights: {
      content: rights.content === true,
      comment: rights.comment === true,
      request: rights.request === true,
    },
    limits: { daily, total },
    used: {
      day: text(used.day) ?? '',
      today: count(used.today) ?? 0,
      total: count(used.total) ?? 0,
    },
    ...(text(value.revokedAt) ? { revokedAt: value.revokedAt as string } : {}),
    ...(text(value.enteredAt) ? { enteredAt: value.enteredAt as string } : {}),
  }
}

function parseMessage(value: unknown): GuestMessage[] {
  if (!isObject(value)) return []
  const { id, shareId, guestName, sentAt } = value

  if (!text(id) || !text(value.text) || !text(guestName) || !text(sentAt)) return []

  return [
    {
      id: id as string,
      shareId: text(shareId) ?? '',
      guestName: guestName as string,
      kind: value.kind === 'request' ? 'request' : 'comment',
      text: value.text as string,
      sentAt: sentAt as string,
    },
  ]
}

function parseActivity(value: unknown): GuestActivity[] {
  if (!isObject(value) || !text(value.id) || !text(value.action) || !text(value.lastAt)) return []

  return [
    {
      id: value.id as string,
      by: value.by === 'owner' ? 'owner' : 'guest',
      action: value.action as string,
      lastAt: value.lastAt as string,
      count: count(value.count) ?? 1,
      ...(text(value.guestName) ? { guestName: value.guestName as string } : {}),
      ...(text(value.path) ? { path: value.path as string } : {}),
    },
  ]
}

export function parseGuestFolder(value: unknown): GuestFolder {
  if (!isObject(value)) throw new Error('Unreadable guest folder')
  const version = isObject(value.version) ? value.version : undefined

  return {
    version:
      version && text(version.publishedAt)
        ? { publishedAt: version.publishedAt as string, files: list(version.files).length }
        : null,
    guests: list(value.guests).map(parseGuest),
    messages: list(value.messages).flatMap(parseMessage),
    activity: list(value.activity).flatMap(parseActivity),
  }
}
