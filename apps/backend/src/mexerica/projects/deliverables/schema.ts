// The shape of a project's deliverables (MEP-1296): specs, plans, tasks, reviews, walkthroughs
// and files a person or a Bot leaves inside a project, filed under a logical folder. The text is
// Markdown kept as data; nothing here reads it as instructions.
import { z } from 'zod'

export const DELIVERABLE_KINDS = ['spec', 'plan', 'task', 'review', 'walkthrough', 'file'] as const
export const DELIVERABLE_STATUSES = ['todo', 'in_progress', 'done'] as const

export const DELIVERABLE_LIMITS = {
  title: 120,
  contentBytes: 200 * 1024,
  perProject: 500,
  folderDepth: 3,
  folderPart: 64,
  link: 2_048,
} as const

/** A deleted deliverable waits this long in the project's trash before it is gone for good. */
export const DELIVERABLE_TRASH_DAYS = 30

/** The saved versions each deliverable keeps: the newest, up to this many and this size. */
export const DELIVERABLE_HISTORY = { versions: 50, bytes: 5 * 1024 * 1024 } as const

export type DeliverableKind = (typeof DELIVERABLE_KINDS)[number]
export type DeliverableStatus = (typeof DELIVERABLE_STATUSES)[number]

/** Who wrote it: a person, or a Bot acting for the person who started its conversation. */
export type DeliverableSource = {
  by: 'person' | 'bot'
  userId: string
  botId?: string
  sessionId?: string
}

export type DeliverableDoc = {
  _id: string
  teamId: string
  projectId: string
  folder: string
  kind: DeliverableKind
  title: string
  status: DeliverableStatus
  content: string
  link: string | null
  source: DeliverableSource
  revision: number
  createdAt: Date
  updatedAt: Date
  /** When its title, text or link last changed; missing on a row saved before MEP-2645. */
  textChangedAt?: Date
  /** Set while it is in the trash: when, by whom, and when it is deleted for good. */
  deletedAt?: Date
  deletedBy?: string
  purgeAfter?: Date
}

export const DELIVERABLE_ID = /^[a-f0-9-]{36}$/u

const PART = /^[^/\\\p{Cc}]+$/u

/** A path like `docs/loja/v1`: up to 3 plain names, no `.` or `..`; empty is the root. */
export function isFolder(value: string): boolean {
  if (value === '') return true
  const parts = value.split('/')

  return (
    parts.length <= DELIVERABLE_LIMITS.folderDepth &&
    parts.every(
      (part) =>
        part.length <= DELIVERABLE_LIMITS.folderPart &&
        part.trim() === part &&
        PART.test(part) &&
        part !== '.' &&
        part !== '..',
    )
  )
}

export const fitsContent = (text: string) =>
  Buffer.byteLength(text, 'utf8') <= DELIVERABLE_LIMITS.contentBytes

export const isWebLink = (value: string) => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

const kind = z.enum(DELIVERABLE_KINDS)
const status = z.enum(DELIVERABLE_STATUSES)
const title = z.string().trim().min(1).max(DELIVERABLE_LIMITS.title)
const folder = z.string().refine(isFolder, 'Up to 3 folder levels')
const content = z.string().refine(fitsContent, 'Up to 200 KB of text')
const link = z.string().max(DELIVERABLE_LIMITS.link).refine(isWebLink, 'A web address')

/** Only a file points somewhere else. */
export const linkFits = (input: { kind: DeliverableKind; link?: string | null }) =>
  !input.link || input.kind === 'file'

export const createDeliverableSchema = z
  .object({
    kind,
    title,
    folder: folder.default(''),
    status: status.default('todo'),
    content: content.default(''),
    link: link.optional(),
  })
  .strict()
  .refine(linkFits, 'Only a file has a link')

export const updateDeliverableSchema = z
  .object({
    expectedRevision: z.number().int().positive().safe(),
    kind: kind.optional(),
    title: title.optional(),
    folder: folder.optional(),
    status: status.optional(),
    content: content.optional(),
    link: link.nullable().optional(),
  })
  .strict()

export const restoreVersionSchema = z
  .object({ expectedRevision: z.number().int().positive().safe() })
  .strict()

export const listDeliverablesSchema = z
  .object({ kind: kind.optional(), status: status.optional(), folder: folder.optional() })
  .strict()

export type CreateDeliverable = z.infer<typeof createDeliverableSchema>
export type UpdateDeliverable = z.infer<typeof updateDeliverableSchema>
export type ListDeliverables = z.infer<typeof listDeliverablesSchema>
