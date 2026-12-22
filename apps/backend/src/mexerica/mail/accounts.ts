// Mail accounts. Every read and write names the team and the owner; nobody else's account is found.
import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { sealers } from '@/lib/byos/secrets'
import { db } from '@/lib/db'

import { ACCOUNT_COLORS, LIMITS } from './contract'
import { mailErrors } from './errors'

import type {
  AccountColor,
  ConnectBody,
  ConnectGmailBody,
  MailAccount,
  UpdateAccountBody,
} from './contract'
import type { MailScope } from './plugin'
import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { Filter } from 'mongodb'

export const ACCOUNTS = 'mexerica_mail_accounts'
/** Which key seals the credential, for the store and for key rotation. */
export const ACCOUNT_SEALED = { sealer: 'linear', fields: ['secret'] } as const

type CommonRow = {
  _id: string
  teamId: string
  ownerUserId: string
  address: string
  displayName: string
  color: AccountColor
  status: MailAccount['status']
  /** Raised when the credential changes, so an open connection made with the old one is dropped. */
  revision: number
  createdAt: Date
}
export type ImapRow = CommonRow & {
  provider: 'imap'
  username: string
  imap: ConnectBody['imap']
  smtp: ConnectBody['smtp']
  secret: EncryptedSecret
}
/** Only the address: the connection, and what it may do, stay with the person's connected accounts. */
export type GmailRow = CommonRow & { provider: 'gmail' }
export type OutlookRow = CommonRow & { provider: 'outlook' }
/** Read and sent through a connection of Mexerica Plugins. */
export type PluginRow = GmailRow | OutlookRow
export type AccountRow = ImapRow | PluginRow

export const mailAccounts = () => db().collection<AccountRow>(ACCOUNTS)
const sealer = sealers[ACCOUNT_SEALED.sealer]
let ready: Promise<unknown> | undefined

function indexes() {
  ready ??= Promise.all([
    mailAccounts().createIndex({ teamId: 1, ownerUserId: 1, address: 1 }, { unique: true }),
    mailAccounts().createIndex({ ownerUserId: 1 }),
  ]).catch((error: unknown) => {
    ready = undefined
    throw error
  })

  return ready
}

export const owned = ({ teamId, userId }: MailScope) => ({ teamId, ownerUserId: userId })

export const mailSealingReady = () => sealer.available()

/** Sealed together with whose it is, so a row copied to another owner or account does not open. */
export const sealFor = (scope: MailScope, id: string, value: unknown) =>
  sealer.seal(JSON.stringify({ ...owned(scope), id, value }))

export function openFor<T>(scope: MailScope, id: string, envelope: EncryptedSecret): T {
  const data = JSON.parse(sealer.open(envelope)) as {
    teamId: string
    ownerUserId: string
    id: string
    value: T
  }

  if (data.teamId !== scope.teamId || data.ownerUserId !== scope.userId || data.id !== id)
    throw mailErrors.notFound()

  return data.value
}

export const accountView = (row: AccountRow): MailAccount => ({
  id: row._id,
  provider: row.provider,
  address: row.address,
  displayName: row.displayName,
  color: row.color,
  status: row.status,
})

export async function listAccounts(scope: MailScope): Promise<AccountRow[]> {
  await indexes()

  return mailAccounts().find(owned(scope)).sort({ createdAt: 1, _id: 1 }).toArray()
}

export async function getAccount(scope: MailScope, id: string): Promise<AccountRow> {
  await indexes()
  const row = await mailAccounts().findOne({ ...owned(scope), _id: id })

  if (!row) throw mailErrors.notFound()

  return row
}

export const passwordOf = (row: ImapRow) =>
  openFor<string>({ teamId: row.teamId, userId: row.ownerUserId }, row._id, row.secret)

async function commonRow(
  scope: MailScope,
  body: Pick<ConnectBody, 'address' | 'displayName'>,
): Promise<CommonRow> {
  const existing = await listAccounts(scope)

  const address = body.address.toLowerCase()

  if (existing.length >= LIMITS.accounts && existing.every((row) => row.address !== address))
    throw mailErrors.limit()
  const color =
    ACCOUNT_COLORS.find((name) => existing.every((row) => row.color !== name)) ??
    ACCOUNT_COLORS[existing.length % ACCOUNT_COLORS.length]!

  return {
    _id: randomUUID(),
    ...owned(scope),
    address,
    displayName: body.displayName,
    color,
    status: 'connected',
    revision: 1,
    createdAt: new Date(),
  }
}

/** Not stored yet: the servers have to accept it first. */
export async function newAccount(scope: MailScope, body: ConnectBody): Promise<ImapRow> {
  const row = await commonRow(scope, body)

  return {
    ...row,
    provider: 'imap',
    username: body.username ?? body.address,
    imap: body.imap,
    smtp: body.smtp,
    secret: sealFor(scope, row._id, body.password),
  }
}

/** Not stored yet: the provider has to answer for this address first. */
export const newPluginAccount = async (
  scope: MailScope,
  body: ConnectGmailBody,
  provider: PluginRow['provider'],
): Promise<PluginRow> => ({ ...(await commonRow(scope, body)), provider })

/** Connecting an address again replaces its servers and credential and keeps its id, name and color. */
export async function saveAccount(row: AccountRow): Promise<AccountRow> {
  await indexes()
  const scope = { teamId: row.teamId, userId: row.ownerUserId }
  const same = await mailAccounts().findOne({ ...owned(scope), address: row.address })

  if (!same) {
    try {
      await mailAccounts().insertOne(row)

      return row
    } catch (error) {
      // Connected twice at once: the other one is there now, so this one replaces it.
      if (error instanceof MongoServerError && error.code === 11000) return saveAccount(row)
      throw error
    }
  }
  if (same.provider !== row.provider) throw mailErrors.exists()
  const saved = await mailAccounts().findOneAndUpdate(
    { ...owned(scope), _id: same._id, provider: row.provider },
    {
      $set: {
        ...(row.provider === 'imap'
          ? {
              username: row.username,
              imap: row.imap,
              smtp: row.smtp,
              secret: sealFor(scope, same._id, passwordOf(row)),
            }
          : {}),
        status: 'connected',
        ...(row.displayName ? { displayName: row.displayName } : {}),
      },
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  )

  if (!saved) throw mailErrors.notFound()

  return saved
}

/** The account as it would be with a new credential, to try before it is saved. */
export const withPassword = (scope: MailScope, row: ImapRow, password: string): ImapRow => ({
  ...row,
  secret: sealFor(scope, row._id, password),
  revision: row.revision + 1,
})

export async function updateAccount(
  scope: MailScope,
  id: string,
  { password, ...plain }: UpdateAccountBody,
): Promise<AccountRow> {
  const saved = await mailAccounts().findOneAndUpdate(
    { ...owned(scope), _id: id },
    {
      $set: {
        ...plain,
        ...(password ? { secret: sealFor(scope, id, password), status: 'connected' as const } : {}),
      },
      $inc: { revision: password ? 1 : 0 },
    },
    { returnDocument: 'after' },
  )

  if (!saved) throw mailErrors.notFound()

  return saved
}

/** Only for the credential that failed: one replaced meanwhile is not marked. */
export const markReconnect = (row: AccountRow) =>
  mailAccounts().updateOne(
    { _id: row._id, ownerUserId: row.ownerUserId, revision: row.revision },
    { $set: { status: 'reconnect' } },
  )

export const eraseMailAccounts = (filter: Filter<AccountRow>) => mailAccounts().deleteMany(filter)

export async function removeAccount(scope: MailScope, id: string): Promise<void> {
  const { deletedCount } = await mailAccounts().deleteOne({ ...owned(scope), _id: id })

  if (!deletedCount) throw mailErrors.notFound()
}
