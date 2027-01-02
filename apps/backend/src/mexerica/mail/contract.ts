// What the app and the server agree on for the E-mail plugin (MEP-1587). Base path: /mexerica-mail/v1/:teamId.
import { z } from 'zod'

export const MAIL_VERSION = 1

export const LIMITS = {
  accounts: 10,
  drafts: 200,
  page: 50,
  recipients: 100,
  bulk: 200,
  subjectChars: 998,
  bodyChars: 200_000,
  attachmentBytes: 8 * 1024 * 1024,
  attachmentsBytes: 20 * 1024 * 1024,
  attachments: 20,
  /** All the files in the drafts of one person in one team. */
  draftFilesBytes: 200 * 1024 * 1024,
  downloadBytes: 25 * 1024 * 1024,
  cursorChars: 2048,
} as const

export const ACCOUNT_COLORS = [
  'orange',
  'green',
  'blue',
  'purple',
  'pink',
  'yellow',
  'gray',
] as const
export const FOLDER_ROLES = [
  'inbox',
  'sent',
  'drafts',
  'archive',
  'trash',
  'junk',
  'other',
] as const
/** What an app has to ask about before it offers it; an older server names none. */
export const MAIL_FEATURES = ['forward', 'search'] as const
/** Providers a person signs in to straight from E-mail, one entry each. */
export const SIGN_IN_PROVIDERS = ['gmail', 'outlook'] as const
/** What a person lets E-mail do with an account they signed in to. Each is asked for by name. */
export const MAIL_ACCESS = ['read', 'organize', 'send'] as const
export const MESSAGE_ACTIONS = ['read', 'unread', 'star', 'unstar', 'archive', 'trash'] as const

const host = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(/^(?=.*[a-z])([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9][a-z0-9-]*$/u)
const imapEndpoint = z.discriminatedUnion('security', [
  z.object({ host, port: z.literal(993), security: z.literal('tls') }).strict(),
  z.object({ host, port: z.literal(143), security: z.literal('starttls') }).strict(),
])
const smtpEndpoint = z.discriminatedUnion('security', [
  z.object({ host, port: z.literal(465), security: z.literal('tls') }).strict(),
  z.object({ host, port: z.literal(587), security: z.literal('starttls') }).strict(),
])
const address = z.string().trim().max(254).email()
const line = (max: number) =>
  z
    .string()
    .max(max)
    .regex(/^[^\r\n\0]*$/u)

export const connectBody = z
  .object({
    address,
    displayName: line(80).default(''),
    username: line(254).min(1).optional(),
    password: z.string().min(1).max(1024),
    imap: imapEndpoint,
    smtp: smtpEndpoint,
  })
  .strict()
/** One of the addresses `GET /accounts/gmail` listed. Its connection stays where the person made it. */
export const connectGmailBody = z.object({ address, displayName: line(80).default('') }).strict()
const initiator = z.string().regex(/^[\w-]{32,128}$/u)

/** `accountId` signs in again for that account: to allow more, or to stop using Connectors. */
export const startSignInBody = z
  .object({
    provider: z.enum(SIGN_IN_PROVIDERS),
    access: z
      .array(z.enum(MAIL_ACCESS))
      .max(MAIL_ACCESS.length)
      .refine((access) => access.includes('read')),
    displayName: line(80).default(''),
    accountId: z.guid().optional(),
    initiator,
  })
  .strict()
export const completeSignInBody = z
  .object({ state: z.string().min(1).max(256), code: z.string().min(1).max(256), initiator })
  .strict()
export const updateAccountBody = z
  .object({
    displayName: line(80).optional(),
    color: z.enum(ACCOUNT_COLORS).optional(),
    password: z.string().min(1).max(1024).optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0)
export const messagesQuery = z
  .object({
    folder: z.string().min(1).max(512).default('INBOX'),
    q: z.string().max(300).optional(),
    /** The `nextCursor` of the page before. */
    cursor: z.string().max(LIMITS.cursorChars).optional(),
  })
  .strict()
export const actionBody = z
  .object({
    messageIds: z.array(z.string().max(900)).min(1).max(LIMITS.bulk),
    action: z.enum(MESSAGE_ACTIONS),
  })
  .strict()

const recipients = z.array(z.object({ name: line(200).default(''), address }).strict())
const draftFields = {
  accountId: z.guid(),
  to: recipients.default([]),
  cc: recipients.default([]),
  bcc: recipients.default([]),
  subject: line(LIMITS.subjectChars).default(''),
  text: z.string().max(LIMITS.bodyChars).default(''),
  /** The message being answered. The server takes the thread headers from it. */
  replyTo: z.string().max(900).optional(),
}
const fewEnough = (draft: { to: unknown[]; cc: unknown[]; bcc: unknown[] }) =>
  draft.to.length + draft.cc.length + draft.bcc.length <= LIMITS.recipients

export const createDraftBody = z
  .object({
    ...draftFields,
    /** The message being passed on. The server copies its files into the draft. */
    forward: z.string().max(900).optional(),
  })
  .strict()
  .refine(fewEnough)
  .refine(({ replyTo, forward }) => !(replyTo && forward))
export const updateDraftBody = z
  .object({ ...draftFields, revision: z.number().int().positive() })
  .strict()
  .refine(fewEnough)
/** The person's yes to one exact version: any edit changes both and the send is refused. */
export const sendBody = z
  .object({ revision: z.number().int().positive(), digest: z.string().regex(/^[a-f0-9]{64}$/u) })
  .strict()

const revision = z.coerce.number().int().positive()

/** Adding a file: its bytes are the body, up to `LIMITS.attachmentBytes`. */
export const attachQuery = z.object({ name: line(200).min(1), revision }).strict()
export const revisionQuery = z.object({ revision }).strict()
export const reopenBody = z.object({ revision: z.number().int().positive() }).strict()

export type MailEndpoint = z.infer<typeof imapEndpoint> | z.infer<typeof smtpEndpoint>
export type ConnectBody = z.infer<typeof connectBody>
export type ConnectGmailBody = z.infer<typeof connectGmailBody>
export type StartSignInBody = z.infer<typeof startSignInBody>
export type CompleteSignInBody = z.infer<typeof completeSignInBody>
export type UpdateAccountBody = z.infer<typeof updateAccountBody>
export type MessagesQuery = z.infer<typeof messagesQuery>
export type ActionBody = z.infer<typeof actionBody>
export type DraftInput = z.infer<typeof createDraftBody>
export type UpdateDraftBody = z.infer<typeof updateDraftBody>
export type SendBody = z.infer<typeof sendBody>
export type MessageAction = (typeof MESSAGE_ACTIONS)[number]
export type MailFeature = (typeof MAIL_FEATURES)[number]
export type SignInProvider = (typeof SIGN_IN_PROVIDERS)[number]
export type MailAccess = (typeof MAIL_ACCESS)[number]
export type FolderRole = (typeof FOLDER_ROLES)[number]
export type AccountColor = (typeof ACCOUNT_COLORS)[number]

/** GET /state, POST /activate and POST /deactivate. 404 while the server flag is off. */
export type MailState = {
  mail: {
    version: number
    providers: MailProvider[]
    features: MailFeature[]
    followUps?: true
    managedFollowUps?: true
    followUpStock?: true
    ownReplyDecisionLinks?: true
    signIn: SignInProvider[]
  }
  active: boolean
}
export type MailProvider = 'imap' | 'gmail' | 'outlook'

export type MailAccount = {
  id: string
  provider: MailProvider
  address: string
  displayName: string
  color: AccountColor
  status: 'connected' | 'reconnect'
  /** Gmail is switched off for the person: nothing may be read from it until it is on again. */
  off?: true
  /** Signed in to here, not through Connectors: what the person allowed. */
  direct?: MailAccess[]
}
/** POST /sign-in. The app opens the address in the person's browser. */
export type StartedSignIn = { authorizeUrl: string; expiresAt: string }
/** GET /accounts/gmail: connected to Mexerica Plugins by this person and not in E-mail yet. */
export type GmailChoices = { addresses: string[] }
export type MailFolder = { path: string; name: string; role: FolderRole; unread: number }
export type MailPerson = { name: string; address: string }
export type MessageSummary = {
  /** Opaque. Names the folder, its validity and the message, never a thing to parse. */
  id: string
  accountId: string
  from: MailPerson[]
  to: MailPerson[]
  subject: string
  /** ISO 8601. */
  date: string
  read: boolean
  starred: boolean
  answered: boolean
  hasAttachments: boolean
}
export type MessagePage = { messages: MessageSummary[]; nextCursor: string | null }
export type MailAttachment = { id: string; name: string; type: string; bytes: number }
export type Message = MessageSummary & {
  cc: MailPerson[]
  replyTo: MailPerson[]
  /** The words of the message, taken from its HTML when it brings no plain text. */
  text: string
  /** Clean HTML for an isolated frame, or null when the message is plain text. */
  html: string | null
  /** How many remote images were left out. Asking again with `?images=1` brings them. */
  blockedImages: number
  /** The body was longer than the server shows. */
  truncated: boolean
  attachments: MailAttachment[]
}
export type DraftState = 'draft' | 'sending' | 'uncertain'
export type Draft = Omit<DraftInput, 'replyTo' | 'forward'> & {
  id: string
  isReply: boolean
  attachments: MailAttachment[]
  state: DraftState
  revision: number
  /** Covers sender, recipients (Cc and Bcc too), subject, text, attachments and revision. */
  digest: string
  updatedAt: string
}
/** POST /drafts. `leftOut` names the files of a forwarded message that did not fit in the draft. */
export type CreatedDraft = { draft: Draft; leftOut: string[] }
/** `uncertain`: it may have gone out; it is never sent again on its own. */
export type SendResult =
  { state: 'sent'; rejected: string[]; savedToSent: boolean } | { state: 'uncertain'; draft: Draft }
