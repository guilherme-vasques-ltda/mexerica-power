// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The allowlisted routes and bodies of E-mail. Never takes a URL, a header or a method from IPC,
// and never puts a value of the request in an error.
import { followUpRequest } from './mail-follow-ups.ts'
import { MAIL_ACCESS, MAIL_LIMITS, MESSAGE_ACTIONS, SIGN_IN_PROVIDERS } from './mail-contract.ts'

import type {
  DraftInput,
  MailDownload,
  MailEndpoint,
  MailOp,
  MailUpload,
  SignInInput,
} from './mail-contract.ts'

export type MailRequest = {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  path: string
  body?: unknown
  timeoutMs: number
}

const invalid = () => new Error('Invalid mail request')

function text(value: unknown, max: number, min = 0): string {
  if (typeof value !== 'string' || value.length < min || value.length > max) throw invalid()

  return value
}

/** One path segment. The app's request guard refuses encoded slashes, so ids never carry one. */
function segment(value: unknown): string {
  const id = text(value, 900, 1)

  if (/[/\\]/u.test(id) || id === '.' || id === '..') throw invalid()

  return encodeURIComponent(id)
}

function revision(value: unknown): number {
  if (!Number.isInteger(value) || (value as number) < 1) throw invalid()

  return value as number
}

export const mailBase = (teamId: string) => `/mexerica-mail/v1/${segment(teamId)}`

const endpoint = (value: MailEndpoint) => ({
  host: text(value?.host, 253, 1),
  port: value.port,
  security: value.security,
})

const FILE_NAME_CHARS = 200

/** A file's own name, cut to what the server takes with its extension kept. */
function fileName(value: unknown): string {
  const name = text(value, 4096, 1).replace(/[\r\n\0]/gu, ' ')

  if (name.length <= FILE_NAME_CHARS) return name
  const extension = /\.[^.]{1,16}$/u.exec(name)?.[0] ?? ''
  const start = name.slice(0, FILE_NAME_CHARS - extension.length).replace(/[\uD800-\uDBFF]$/u, '')

  return `${start}${extension}`
}

const people = (value: DraftInput['to']) => {
  if (!Array.isArray(value) || value.length > MAIL_LIMITS.recipients) throw invalid()

  return value.map((person) => ({
    name: text(person?.name, 200),
    address: text(person?.address, 254, 3),
  }))
}

function draftBody(value: DraftInput) {
  return {
    accountId: text(value?.accountId, 64, 1),
    to: people(value.to),
    cc: people(value.cc),
    bcc: people(value.bcc),
    subject: text(value.subject, MAIL_LIMITS.subjectChars),
    text: text(value.text, MAIL_LIMITS.bodyChars),
    ...(value.replyTo === undefined ? {} : { replyTo: text(value.replyTo, 900, 1) }),
  }
}

const read = (path: string): MailRequest => ({ method: 'GET', path, timeoutMs: 60_000 })
const write = (method: MailRequest['method'], path: string, body?: unknown): MailRequest => ({
  method,
  path,
  ...(body === undefined ? {} : { body }),
  timeoutMs: 60_000,
})

type Builder<K extends MailOp['kind']> = (base: string, op: MailOp & { kind: K }) => MailRequest

const account = (base: string, id: string) => `${base}/accounts/${segment(id)}`
const draft = (base: string, id: string) => `${base}/drafts/${segment(id)}`

/** One route per operation; the type fails when one is missing. */
const REQUESTS: { [K in MailOp['kind']]: Builder<K> } = {
  state: (base) => read(`${base}/state`),
  activate: (base) => write('POST', `${base}/activate`),
  deactivate: (base) => write('POST', `${base}/deactivate`),
  followUps: (base, op) => write('POST', base + '/follow-ups', followUpRequest(op.body)),
  accounts: (base) => read(`${base}/accounts`),
  connect: (base, op) => {
    const { address, displayName, username, password, imap, smtp } = op.body

    return write('POST', `${base}/accounts`, {
      address: text(address, 254, 3),
      displayName: text(displayName, 80),
      ...(username === undefined ? {} : { username: text(username, 254, 1) }),
      password: text(password, 1024, 1),
      imap: endpoint(imap),
      smtp: endpoint(smtp),
    })
  },
  gmailChoices: (base) => read(`${base}/accounts/gmail`),
  connectGmail: (base, op) =>
    write('POST', `${base}/accounts/gmail`, {
      address: text(op.body.address, 254, 3),
      displayName: text(op.body.displayName, 80),
    }),
  updateAccount: (base, op) => {
    const { displayName, color, password } = op.body

    return write('PATCH', account(base, op.accountId), {
      ...(displayName === undefined ? {} : { displayName: text(displayName, 80) }),
      ...(color === undefined ? {} : { color: text(color, 16, 1) }),
      ...(password === undefined ? {} : { password: text(password, 1024, 1) }),
    })
  },
  removeAccount: (base, op) => write('DELETE', account(base, op.accountId)),
  leaveSignIn: (base, op) => write('DELETE', `${account(base, op.accountId)}/sign-in`),
  folders: (base, op) => read(`${account(base, op.accountId)}/folders`),
  messages: (base, op) => {
    const query = new URLSearchParams({ folder: text(op.folder, 512, 1) })

    if (op.q) query.set('q', text(op.q, 300))
    if (op.cursor) query.set('cursor', text(op.cursor, MAIL_LIMITS.cursorChars))

    return read(`${account(base, op.accountId)}/messages?${query.toString()}`)
  },
  message: (base, op) =>
    read(
      `${account(base, op.accountId)}/messages/${segment(op.messageId)}${op.images ? '?images=1' : ''}`,
    ),
  act: (base, op) => {
    const ids = op.messageIds

    if (!Array.isArray(ids) || !ids.length || ids.length > MAIL_LIMITS.bulk) throw invalid()
    if (!MESSAGE_ACTIONS.includes(op.action)) throw invalid()

    return write('POST', `${account(base, op.accountId)}/actions`, {
      messageIds: ids.map((id) => text(id, 900, 1)),
      action: op.action,
    })
  },
  drafts: (base) => read(`${base}/drafts`),
  createDraft: (base, op) => write('POST', `${base}/drafts`, draftBody(op.body)),
  forward: (base, op) => {
    const body = { ...draftBody(op.body), forward: text(op.body.forward, 900, 1) }

    // The server reads every file of the message before it answers.
    return { ...write('POST', `${base}/drafts`, body), timeoutMs: 120_000 }
  },
  updateDraft: (base, op) =>
    write('PUT', draft(base, op.draftId), {
      ...draftBody(op.body),
      revision: revision(op.revision),
    }),
  deleteDraft: (base, op) => write('DELETE', draft(base, op.draftId)),
  send: (base, op) => {
    if (!/^[a-f0-9]{64}$/u.test(op.digest)) throw invalid()
    const body = { revision: revision(op.revision), digest: op.digest }

    return { ...write('POST', `${draft(base, op.draftId)}/send`, body), timeoutMs: 120_000 }
  },
  reopen: (base, op) =>
    write('POST', `${draft(base, op.draftId)}/reopen`, { revision: revision(op.revision) }),
  removeAttachment: (base, op) =>
    write(
      'DELETE',
      `${draft(base, op.draftId)}/attachments/${segment(op.attachmentId)}?revision=${String(revision(op.revision))}`,
    ),
}

export function mailRequest(teamId: string, op: MailOp): MailRequest {
  const base = mailBase(teamId)

  // The kind comes over IPC, so it is checked before it picks anything.
  if (!Object.hasOwn(REQUESTS, op.kind)) throw invalid()

  return (REQUESTS[op.kind] as (base: string, op: MailOp) => MailRequest)(base, op)
}

export function signInRequest(teamId: string, input: SignInInput, initiator: string): MailRequest {
  if (!SIGN_IN_PROVIDERS.includes(input.provider) || !Array.isArray(input.access)) throw invalid()

  return write('POST', `${mailBase(teamId)}/sign-in`, {
    provider: input.provider,
    access: MAIL_ACCESS.filter((each) => each === 'read' || input.access.includes(each)),
    displayName: text(input.displayName, 80),
    ...(input.accountId === undefined ? {} : { accountId: text(input.accountId, 64, 1) }),
    initiator,
  })
}

export const completeSignInRequest = (
  teamId: string,
  body: { state: string; code: string; initiator: string },
): MailRequest =>
  write('POST', `${mailBase(teamId)}/sign-in/complete`, {
    state: text(body.state, 256, 1),
    code: text(body.code, 256, 1),
    initiator: body.initiator,
  })

export function uploadRequest(teamId: string, file: MailUpload) {
  if (!(file.bytes instanceof Uint8Array) || file.bytes.length > MAIL_LIMITS.attachmentBytes)
    throw invalid()
  const query = new URLSearchParams({
    name: fileName(file.name),
    revision: String(revision(file.revision)),
  })
  const type = /^[\w.+-]+\/[\w.+-]+$/u.test(file.type) ? file.type : 'application/octet-stream'

  return {
    path: `${mailBase(teamId)}/drafts/${segment(file.draftId)}/attachments?${query.toString()}`,
    type,
  }
}

export const downloadPath = (teamId: string, file: MailDownload) =>
  `${mailBase(teamId)}/accounts/${segment(file.accountId)}/messages/${segment(file.messageId)}/attachments/${segment(file.attachmentId)}`
