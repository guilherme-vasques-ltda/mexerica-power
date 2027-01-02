import { z } from 'zod'

export const GUEST_FOLDER_PATH = '/mexerica-guest'
export const MAX_ACTIVE_GUESTS = 10
export const MAX_VERSION_BYTES = 1024 * 1024
export const MAX_FORM_BYTES = 24 * 1024
export const MAX_MESSAGE_LENGTH = 2000
export const DEFAULT_DURATION_DAYS = 30
export const DEFAULT_LIMITS = { daily: 20, total: 200 }

const flag = z.boolean().default(false)

export const guestRightsSchema = z
  .object({ content: flag, comment: flag, request: flag })
  .strict()
  .refine((rights) => !rights.request || rights.comment)

export type GuestRights = z.output<typeof guestRightsSchema>

export const PRESETS = {
  view: { content: true, comment: false, request: false },
  comment: { content: true, comment: true, request: false },
  collaborate: { content: true, comment: true, request: true },
} as const satisfies Record<string, GuestRights>

const durationDays = z.union([z.literal(7), z.literal(30), z.literal(90)])
const limitsSchema = z
  .object({ daily: z.number().int().min(1).max(200), total: z.number().int().min(1).max(2000) })
  .strict()

export const inviteGuestSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    rights: guestRightsSchema.default({ content: false, comment: false, request: false }),
    limits: limitsSchema.partial().optional(),
    durationDays: durationDays.default(DEFAULT_DURATION_DAYS),
  })
  .strict()

// Omitted fields leave the current settings in place. A supplied rights object replaces the
// current rights. A supplied duration starts at the time of the change.
export const updateGuestSchema = z
  .object({
    rights: guestRightsSchema.optional(),
    limits: limitsSchema.partial().optional(),
    durationDays: durationDays.optional(),
    renewLink: z.literal(true).optional(),
  })
  .strict()

const filePath = z.string().min(1).max(4096)
const guestFileSchema = z
  .object({
    path: filePath,
    previousPath: filePath.optional(),
    status: z.enum(['added', 'modified', 'deleted', 'renamed']),
    additions: z.number().int().nonnegative(),
    deletions: z.number().int().nonnegative(),
    patch: z.string().max(MAX_VERSION_BYTES).optional(),
    omitted: z.enum(['binary', 'tooLarge', 'generated', 'special']).optional(),
  })
  .strict()

export const publishVersionSchema = z.object({ files: z.array(guestFileSchema).max(300) }).strict()

export const guestMessageSchema = z
  .object({
    text: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
    kind: z.enum(['comment', 'request']).default('comment'),
  })
  .strict()

export type GuestLimits = z.output<typeof limitsSchema>
export type GuestUsage = { day: string; today: number; total: number }
export type GuestFile = z.output<typeof guestFileSchema>
export type PublishedGuestFile = Omit<GuestFile, 'omitted'> & {
  omitted?: NonNullable<GuestFile['omitted']> | 'protected'
}

export type GuestView = {
  id: string
  name: string
  rights: GuestRights
  limits: GuestLimits
  used: GuestUsage
  expiresAt: string
  revokedAt?: string
  enteredAt?: string
}

export type FolderVersionView = {
  publishedAt: string
  files: Omit<PublishedGuestFile, 'patch'>[]
}

export type GuestMessageKind = z.output<typeof guestMessageSchema>['kind']
export type GuestAction =
  | GuestMessageKind
  | 'enter'
  | 'list'
  | 'file'
  | 'quota'
  | 'denied'
  | 'invite'
  | 'update'
  | 'publish'
  | 'revoke'

export type GuestActivity = {
  id: string
  shareId?: string
  guestName?: string
  by: 'guest' | 'owner'
  action: GuestAction
  path?: string
  firstAt: string
  lastAt: string
  count: number
}

export type GuestMessage = {
  id: string
  shareId: string
  guestName: string
  kind: GuestMessageKind
  text: string
  sentAt: string
}

// Owner API, relative to /teams/:teamId/mexerica-guest-folders.
export type GuestFolderCapabilities = { guestFolders: 1 } // GET /capabilities
export type GuestFolderResponse = {
  // GET /:sessionId
  version: FolderVersionView | null
  guests: GuestView[]
  messages: GuestMessage[]
  activity: GuestActivity[]
}
export type PublishVersionRequest = z.input<typeof publishVersionSchema> // PUT /:sessionId/version
export type PublishVersionResponse = { version: FolderVersionView; hiddenPaths: string[] }
export type InviteGuestRequest = z.input<typeof inviteGuestSchema> // POST /:sessionId/guests
export type InviteGuestResponse = { guest: GuestView; url: string }
export type UpdateGuestRequest = z.input<typeof updateGuestSchema> // PATCH /:sessionId/guests/:guestId
export type UpdateGuestResponse = { guest: GuestView; url?: string }
export type RevokeGuestResponse = { ok: true } // DELETE /:sessionId/guests/:guestId
