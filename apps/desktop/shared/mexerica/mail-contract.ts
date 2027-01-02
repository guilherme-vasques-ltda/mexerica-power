// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What the server and the E-mail page agree on (MEP-1587). The source of truth is
// apps/backend/src/mexerica/mail/contract.ts; contract.test.ts fails when the two drift.

export const MAIL_LIMITS = {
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
  /** Where the next page of a folder or search starts, as the server gave it. */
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
export const MESSAGE_ACTIONS = ['read', 'unread', 'star', 'unstar', 'archive', 'trash'] as const

/** Providers a person signs in to straight from E-mail, and what they may allow there. */
export const SIGN_IN_PROVIDERS = ['gmail', 'outlook'] as const
export const MAIL_ACCESS = ['read', 'organize', 'send'] as const

export type SignInProvider = (typeof SIGN_IN_PROVIDERS)[number]
export type MailAccess = (typeof MAIL_ACCESS)[number]
export type AccountColor = (typeof ACCOUNT_COLORS)[number]
export type FolderRole = (typeof FOLDER_ROLES)[number]
export type MessageAction = (typeof MESSAGE_ACTIONS)[number]

export type MailEndpoint =
  | { host: string; port: 993 | 465; security: 'tls' }
  | { host: string; port: 143 | 587; security: 'starttls' }

export type ConnectBody = {
  address: string
  displayName: string
  username?: string
  password: string
  imap: MailEndpoint
  smtp: MailEndpoint
}
/** One of the addresses `gmailChoices` listed. */
export type ConnectGmailBody = { address: string; displayName: string }
export type UpdateAccountBody = { displayName?: string; color?: AccountColor; password?: string }

/** What this app offers only when the server names it; an older server names none. */
export const MAIL_FEATURES = ['forward', 'search'] as const
export type MailFeature = (typeof MAIL_FEATURES)[number]
export type MailState = {
  mail: {
    version: number
    providers: string[]
    features?: string[]
    signIn?: string[]
    followUps?: true
    managedFollowUps?: true
    followUpStock?: true
    ownReplyDecisionLinks?: true
  }
  active: boolean
}
export type MailAccount = {
  id: string
  provider: string
  address: string
  displayName: string
  color: AccountColor
  status: 'connected' | 'reconnect'
  /** Gmail is switched off for the person: nothing may be read from it until it is on again. */
  off?: true
  /** Signed in to here, not through Connectors: what the person allowed. */
  direct?: MailAccess[]
}
/** `accountId` signs in again for that account. The app adds the secret only it keeps. */
export type SignInInput = {
  provider: SignInProvider
  access: MailAccess[]
  displayName: string
  accountId?: string
}
/** What the browser's return finished, for the person and team that started it. */
export type SignInReturn = { userId?: string; teamId?: string } & (
  { account: MailAccount } | { error: string }
)
/** Connected to Mexerica Plugins by this person and not in E-mail yet. */
export type GmailChoices = { addresses: string[] }
export type MailFolder = { path: string; name: string; role: FolderRole; unread: number }
export type MailPerson = { name: string; address: string }
export type MessageSummary = {
  id: string
  accountId: string
  from: MailPerson[]
  to: MailPerson[]
  subject: string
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
  text: string
  html: string | null
  blockedImages: number
  truncated: boolean
  attachments: MailAttachment[]
}
export type DraftInput = {
  accountId: string
  to: MailPerson[]
  cc: MailPerson[]
  bcc: MailPerson[]
  subject: string
  text: string
  /** The message being answered. The server takes the thread headers from it. */
  replyTo?: string
}
/** `forward` is the message being passed on. The server copies its files into the draft. */
export type ForwardInput = Omit<DraftInput, 'replyTo'> & { forward: string }
/** `leftOut` names the files that did not fit in the draft. */
export type CreatedDraft = { draft: Draft; leftOut: string[] }
export type DraftState = 'draft' | 'sending' | 'uncertain'
export type Draft = Omit<DraftInput, 'replyTo'> & {
  id: string
  isReply: boolean
  attachments: MailAttachment[]
  state: DraftState
  revision: number
  digest: string
  updatedAt: string
}
export type SendResult =
  { state: 'sent'; rejected: string[]; savedToSent: boolean } | { state: 'uncertain'; draft: Draft }

/** Everything the page may ask the server for; request.ts turns each into one allowed route. */
export type MailOp =
  | { kind: 'followUps'; body: import('./mail-follow-ups.ts').FollowUpAction }
  | { kind: 'state' | 'activate' | 'deactivate' | 'accounts' | 'gmailChoices' | 'drafts' }
  | { kind: 'connect'; body: ConnectBody }
  | { kind: 'connectGmail'; body: ConnectGmailBody }
  | { kind: 'updateAccount'; accountId: string; body: UpdateAccountBody }
  | { kind: 'removeAccount' | 'leaveSignIn'; accountId: string }
  | { kind: 'folders'; accountId: string }
  | { kind: 'messages'; accountId: string; folder: string; q?: string; cursor?: string }
  | { kind: 'message'; accountId: string; messageId: string; images?: boolean }
  | { kind: 'act'; accountId: string; messageIds: string[]; action: MessageAction }
  | { kind: 'createDraft'; body: DraftInput }
  | { kind: 'forward'; body: ForwardInput }
  | { kind: 'updateDraft'; draftId: string; revision: number; body: DraftInput }
  | { kind: 'deleteDraft'; draftId: string }
  | { kind: 'send'; draftId: string; revision: number; digest: string }
  | { kind: 'reopen'; draftId: string; revision: number }
  | { kind: 'removeAttachment'; draftId: string; attachmentId: string; revision: number }

export type MailUpload = {
  draftId: string
  revision: number
  name: string
  type: string
  bytes: Uint8Array
}
export type MailDownload = {
  accountId: string
  messageId: string
  attachmentId: string
  name: string
}

export type MailWindowApi = {
  /** Opens the provider's page in the browser; `onMailSignIn` tells how it ended. */
  mexericaMailSignIn(userId: string, teamId: string, input: SignInInput): Promise<void>
  onMailSignIn(cb: (result: SignInReturn) => void): () => void
  /** `null` for `state` when the server has no E-mail. */
  mexericaMail(userId: string, teamId: string, op: MailOp): Promise<unknown>
  mexericaMailAttach(userId: string, teamId: string, file: MailUpload): Promise<{ draft: Draft }>
  /** Asks where to save, then writes the file there; false when the person cancelled. */
  mexericaMailDownload(userId: string, teamId: string, file: MailDownload): Promise<boolean>
}
