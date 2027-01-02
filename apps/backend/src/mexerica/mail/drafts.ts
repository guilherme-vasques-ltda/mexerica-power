// Drafts and their files. Each belongs to one person, sealed, and every change names the version it changes.
import { createHash, randomUUID } from 'node:crypto'

import { db } from '@/lib/db'

import { digestOf } from '../canonical-json'

import { ACCOUNT_SEALED, openFor, owned, sealFor } from './accounts'
import { LIMITS } from './contract'
import { mailErrors } from './errors'
import { SEND_TIMEOUT_MS } from './smtp'

import type { AccountRow } from './accounts'
import type { Draft, DraftInput, DraftState, MailAttachment } from './contract'
import type { NewFile } from './message-view'
import type { MailScope } from './plugin'
import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { ClientSession, Filter } from 'mongodb'

export const DRAFTS = 'mexerica_mail_drafts'
export const DRAFT_FILES = 'mexerica_mail_draft_files'
/** Which key seals both, for the store and for key rotation. */
export const DRAFT_SEALED = { sealer: ACCOUNT_SEALED.sealer, fields: ['content'] } as const

/** The message a draft answers: its id here and the headers that keep the conversation together. */
export type ReplySource = {
  id: string
  messageId?: string
  references: string[]
  /** Gmail's own name for the conversation, good only in the account it came from. */
  threadId?: string
}
export type DraftFile = MailAttachment & { sha256: string }
export type DraftContent = Pick<DraftInput, 'to' | 'cc' | 'bcc' | 'subject' | 'text'> & {
  reply?: ReplySource
  files: DraftFile[]
}
export type DraftRow = {
  stockBinding?: import('./stock-reply').StockBinding
  _id: string
  teamId: string
  ownerUserId: string
  accountId: string
  content: EncryptedSecret
  state: DraftState
  revision: number
  updatedAt: Date
  sendingSince?: Date
}
type FileRow = Pick<DraftRow, '_id' | 'teamId' | 'ownerUserId' | 'content'> & {
  draftId: string
  bytes: number
}

/** After this a send nobody finished recording counts as one that may have gone out. */
const LOST_MS = 2 * SEND_TIMEOUT_MS

export const mailDrafts = () => db().collection<DraftRow>(DRAFTS)
export const mailDraftFiles = () => db().collection<FileRow>(DRAFT_FILES)
let ready: Promise<unknown> | undefined

function indexes() {
  ready ??= Promise.all([
    mailDrafts().createIndex({ teamId: 1, ownerUserId: 1, updatedAt: -1 }),
    mailDrafts().createIndex({ ownerUserId: 1 }),
    mailDraftFiles().createIndex({ teamId: 1, ownerUserId: 1, draftId: 1 }),
    mailDraftFiles().createIndex({ ownerUserId: 1 }),
  ]).catch((error: unknown) => {
    ready = undefined
    throw error
  })

  return ready
}

const isLost = (row: DraftRow) =>
  row.state === 'sending' && Date.now() - (row.sendingSince?.getTime() ?? 0) > LOST_MS
const stateOf = (row: DraftRow): DraftState => (isLost(row) ? 'uncertain' : row.state)

export const contentOf = (row: DraftRow) =>
  openFor<DraftContent>({ teamId: row.teamId, userId: row.ownerUserId }, row._id, row.content)

const fileView = ({ id, name, type, bytes }: DraftFile): MailAttachment => ({
  id,
  name,
  type,
  bytes,
})

/** `account` is undefined once the person removed it: the draft stays and waits for another one. */
export function draftView(row: DraftRow, account: AccountRow | undefined): Draft {
  const { reply, files, ...content } = contentOf(row)

  return {
    id: row._id,
    accountId: row.accountId,
    ...content,
    isReply: !!reply,
    attachments: files.map(fileView),
    state: stateOf(row),
    revision: row.revision,
    digest: digestOf({
      draft: row._id,
      revision: row.revision,
      from: account
        ? { account: account._id, name: account.displayName, address: account.address }
        : null,
      ...content,
      reply: reply ? { messageId: reply.messageId, references: reply.references } : null,
      files,
    }),
    updatedAt: row.updatedAt.toISOString(),
  }
}

export async function listDrafts(scope: MailScope): Promise<DraftRow[]> {
  await indexes()

  return mailDrafts().find(owned(scope)).sort({ updatedAt: -1, _id: 1 }).toArray()
}

export async function getDraft(scope: MailScope, id: string): Promise<DraftRow> {
  const row = await mailDrafts().findOne({ ...owned(scope), _id: id })

  if (!row) throw mailErrors.notFound()

  return row
}

/** The draft, only if it still is the version the person has on the screen and can be changed. */
export async function editable(scope: MailScope, id: string, revision: number): Promise<DraftRow> {
  const row = await getDraft(scope, id)

  if (row.state !== 'draft' || row.revision !== revision) throw mailErrors.changed()

  return row
}

export async function createDraft(
  scope: MailScope,
  accountId: string,
  content: DraftContent,
  stockBinding?: DraftRow['stockBinding'],
  session?: ClientSession,
): Promise<DraftRow> {
  await indexes()
  if ((await mailDrafts().countDocuments(owned(scope), { session })) >= LIMITS.drafts)
    throw mailErrors.draftLimit()
  const _id = randomUUID()
  const row: DraftRow = {
    _id,
    ...(stockBinding ? { stockBinding } : {}),
    ...owned(scope),
    accountId,
    content: sealFor(scope, _id, content),
    state: 'draft',
    revision: 1,
    updatedAt: new Date(),
  }

  await mailDrafts().insertOne(row, { session })

  return row
}

async function change(
  row: DraftRow,
  from: Filter<DraftRow>,
  set: Partial<DraftRow>,
  { bump = true } = {},
): Promise<DraftRow> {
  const saved = await mailDrafts().findOneAndUpdate(
    { _id: row._id, ownerUserId: row.ownerUserId, revision: row.revision, ...from },
    { $set: { ...set, updatedAt: new Date() }, $inc: { revision: bump ? 1 : 0 } },
    { returnDocument: 'after' },
  )

  if (!saved) throw mailErrors.changed()

  return saved
}

export const saveDraft = (
  scope: MailScope,
  row: DraftRow,
  content: DraftContent,
  accountId = row.accountId,
) => change(row, { state: 'draft' }, { accountId, content: sealFor(scope, row._id, content) })

/** Only one caller gets it, once for each version: a second click or a retry finds it taken. */
export const claimForSending = (row: DraftRow) =>
  change(row, { state: 'draft' }, { state: 'sending', sendingSince: new Date() }, { bump: false })

export const settle = (row: DraftRow, state: 'draft' | 'uncertain', bump = false) =>
  change(row, { state: 'sending' }, { state }, { bump })

/** The person looked and decided to go on. It becomes another version, so it needs another yes. */
export async function reopenDraft(scope: MailScope, id: string, revision: number) {
  const row = await getDraft(scope, id)

  if (stateOf(row) !== 'uncertain' || row.revision !== revision) throw mailErrors.changed()

  return change(row, { state: row.state }, { state: 'draft' })
}

async function filesBytes(scope: MailScope): Promise<number> {
  const [sum] = await mailDraftFiles()
    .aggregate<{ bytes: number }>([
      { $match: owned(scope) },
      { $group: { _id: null, bytes: { $sum: '$bytes' } } },
    ])
    .toArray()

  return sum?.bytes ?? 0
}

export async function addFile(
  scope: MailScope,
  row: DraftRow,
  { name, type, bytes }: NewFile,
): Promise<DraftRow> {
  const content = contentOf(row)
  const total = content.files.reduce((sum, file) => sum + file.bytes, bytes.length)

  if (bytes.length > LIMITS.attachmentBytes || total > LIMITS.attachmentsBytes)
    throw mailErrors.tooLarge()
  if (content.files.length >= LIMITS.attachments) throw mailErrors.tooLarge()
  const id = randomUUID()
  const sha256 = createHash('sha256').update(bytes).digest('hex')

  await mailDraftFiles().insertOne({
    _id: id,
    ...owned(scope),
    draftId: row._id,
    bytes: bytes.length,
    content: sealFor(scope, id, bytes.toString('base64')),
  })
  try {
    // Counted with this file already in, so two at once cannot both take the last space.
    if ((await filesBytes(scope)) > LIMITS.draftFilesBytes) throw mailErrors.draftSpace()

    return await saveDraft(scope, row, {
      ...content,
      files: [...content.files, { id, name, type, bytes: bytes.length, sha256 }],
    })
  } catch (error) {
    await mailDraftFiles().deleteOne({ _id: id })
    throw error
  }
}

export async function removeFile(scope: MailScope, row: DraftRow, id: string): Promise<DraftRow> {
  const content = contentOf(row)

  if (!content.files.some((file) => file.id === id)) throw mailErrors.notFound()
  const saved = await saveDraft(scope, row, {
    ...content,
    files: content.files.filter((file) => file.id !== id),
  })

  await mailDraftFiles().deleteOne({ ...owned(scope), _id: id })

  return saved
}

/** The bytes the person confirmed, or nothing is sent. */
export async function fileBytes(scope: MailScope, file: DraftFile): Promise<Buffer> {
  const row = await mailDraftFiles().findOne({ ...owned(scope), _id: file.id })
  const bytes = row && Buffer.from(openFor<string>(scope, file.id, row.content), 'base64')

  if (!bytes || createHash('sha256').update(bytes).digest('hex') !== file.sha256)
    throw mailErrors.changed()

  return bytes
}

export async function dropDraft(row: DraftRow, state: DraftState): Promise<boolean> {
  const owner = { teamId: row.teamId, ownerUserId: row.ownerUserId }
  const { _id, revision } = row
  const { deletedCount } = await mailDrafts().deleteOne({ ...owner, _id, revision, state })

  if (!deletedCount) return false
  await mailDraftFiles().deleteMany({ ...owner, draftId: _id })

  return true
}

/** Only as it was left here: one edited or sent from another window meanwhile stays. */
export const dropUntouched = (row: DraftRow) => dropDraft(row, 'draft')

export async function removeDraft(scope: MailScope, id: string): Promise<void> {
  const row = await getDraft(scope, id)

  if (stateOf(row) === 'sending') throw mailErrors.changed()
  if (!(await dropDraft(row, row.state))) throw mailErrors.changed()
}

export const eraseMailDrafts = (scope: MailScope) =>
  Promise.all([mailDrafts().deleteMany(owned(scope)), mailDraftFiles().deleteMany(owned(scope))])
