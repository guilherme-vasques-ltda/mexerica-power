// mexerica_box_accounts: a team's own accounts with a cloud machine provider other than instabox
// and k8s, each with its limits. The key is sealed with the cloud machines' BYOS sealer (the one
// instabox accounts use) inside an envelope bound to the team, the account and the provider, as
// the coding plugins' store does, so a copied envelope opens nowhere else. Only this file opens it.
import { sealers } from '@/lib/byos/secrets'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { Collection } from 'mongodb'

export const BOX_ACCOUNTS = 'mexerica_box_accounts'

/** What the account may spend before the person is asked on a card. */
export type BoxAccountLimits = {
  /** Machines running at the same time. */
  maxRunning: number
  /** The sizes a machine may have; the largest is the account's maximum. Empty takes any. */
  sizes: string[]
  /** Every machine ends on its own after this long, and is never kept longer at once. */
  autoStopHours: number
  createsPerDay: number
  /** Only where the provider says what the account spent. */
  usdPerDay?: number
  /** Optional team estimates for the default size. Never used as provider billing data. */
  routing?: { hourlyUsd?: number; latencyMs?: number; priority?: number; automatic?: boolean }
}

/**
 * What the account ordered this UTC day, within its limit or on a card: creations, which a
 * machine's end never gives back, the cost they and every resize or extension were projected to
 * add, and the creations still being ordered. `rev` changes on every reservation, so two
 * reservations made at once cannot both pass.
 */
export type BoxAccountUsage = {
  day: string
  creates: number
  usd?: number
  /** Set once an operation's cost could not be projected: the rest of the day asks on a card. */
  unmeasured?: boolean
  pending: Date[]
  rev: number
}

export type BoxAccount = {
  _id: string
  teamId: string
  provider: string
  label: string
  limits: BoxAccountLimits
  /** Set when the provider refused the key; a new key clears it. */
  keyRejectedAt?: Date
  usage?: BoxAccountUsage
  createdBy: string
  createdAt: Date
  updatedAt: Date
}

type BoxAccountRow = BoxAccount & { secret: EncryptedSecret }

/** Which sealer keeps the key and in which field, so the master key's rotation moves it too. */
export const BOX_ACCOUNT_SEALED = { sealer: 'instabox', fields: ['secret'] } as const

const SEALER = sealers[BOX_ACCOUNT_SEALED.sealer]
const KIND = 'box-account-key'

export const boxAccountsCollection = (): Collection<BoxAccountRow> =>
  db().collection<BoxAccountRow>(BOX_ACCOUNTS)

let indexed: Promise<unknown> | null = null

function ensureIndexes(): Promise<unknown> {
  indexed ??= boxAccountsCollection()
    .createIndex({ teamId: 1, provider: 1 })
    .catch((error: unknown) => {
      indexed = null
      throw error
    })

  return indexed
}

type Owner = Pick<BoxAccount, '_id' | 'teamId' | 'provider'>

function seal(owner: Owner, apiKey: string): EncryptedSecret {
  const { _id: id, teamId, provider } = owner

  return SEALER.seal(JSON.stringify({ id, teamId, provider, kind: KIND, value: apiKey }))
}

function open(row: BoxAccountRow): string {
  const data = JSON.parse(SEALER.open(row.secret)) as Record<string, unknown>

  if (
    data.kind !== KIND ||
    data.id !== row._id ||
    data.teamId !== row.teamId ||
    data.provider !== row.provider ||
    typeof data.value !== 'string'
  )
    throw new AppError(409, 'box_account_key_unreadable', 'Paste the account key again.')

  return data.value
}

/** Whether this server can keep a key at all. */
export const canSealBoxKeys = () => SEALER.available()

const NO_SECRET = { projection: { secret: 0 } } as const

export async function insertBoxAccount(account: BoxAccount, apiKey: string): Promise<void> {
  await ensureIndexes()
  await boxAccountsCollection().insertOne({ ...account, secret: seal(account, apiKey) })
}

export const listBoxAccounts = (teamId: string, provider?: string): Promise<BoxAccount[]> =>
  boxAccountsCollection()
    .find({ teamId, ...(provider ? { provider } : {}) }, NO_SECRET)
    .sort({ createdAt: 1 })
    .toArray()

export const findBoxAccount = (teamId: string, id: string): Promise<BoxAccount | null> =>
  boxAccountsCollection().findOne({ _id: id, teamId }, NO_SECRET)

/** A new key for the same account, so its machines stay on it; clears a refusal. */
export async function replaceBoxAccountKey(account: BoxAccount, apiKey: string, now: Date) {
  const result = await boxAccountsCollection().updateOne(asRead(account), {
    $set: { secret: seal(account, apiKey), updatedAt: now },
    $unset: { keyRejectedAt: '' },
  })

  if (!result.matchedCount) throw changed()
}

export async function updateBoxAccount(
  account: Owner,
  changes: Partial<Pick<BoxAccount, 'label' | 'limits'>>,
  now: Date,
) {
  await boxAccountsCollection().updateOne(
    { _id: account._id, teamId: account.teamId },
    { $set: { ...changes, updatedAt: now } },
  )
}

/** Marks the refused key only, never one pasted since. */
export async function markBoxAccountKeyRejected(teamId: string, id: string, apiKey: string) {
  const row = await boxAccountsCollection().findOne({
    _id: id,
    teamId,
    keyRejectedAt: { $exists: false },
  })

  if (!row || open(row) !== apiKey) return
  await boxAccountsCollection().updateOne(
    { _id: id, teamId, secret: row.secret },
    { $set: { keyRejectedAt: new Date() } },
  )
}

/** Takes `next` only while nobody reserved since `account` was read; false when someone did. */
/** Matches the account only while its usage is still the day and revision that were read. */
const asRead = (account: BoxAccount) => ({
  _id: account._id,
  teamId: account.teamId,
  updatedAt: account.updatedAt,
  'usage.rev': account.usage ? account.usage.rev : { $exists: false },
  'usage.day': account.usage ? account.usage.day : { $exists: false },
})

export async function reserveBoxUsage(account: BoxAccount, next: BoxAccountUsage) {
  const { matchedCount } = await boxAccountsCollection().updateOne(asRead(account), {
    $set: { usage: next },
  })

  return matchedCount === 1
}

/**
 * Adds an ended machine's spending to `today`, on the usage that was read only: added to the same
 * day, or starting `today` over an older one. Unknown spending marks the day unmeasured.
 */
export async function chargeBoxUsage(
  account: BoxAccount,
  today: BoxAccountUsage,
  usd: number | undefined,
): Promise<boolean> {
  const unmeasured = usd === undefined ? { unmeasured: true } : {}
  const update =
    account.usage?.day === today.day
      ? {
          $inc: { 'usage.usd': usd ?? 0, 'usage.rev': 1 },
          ...(usd === undefined ? { $set: { 'usage.unmeasured': true } } : {}),
        }
      : {
          $set: {
            usage: {
              ...today,
              usd: (today.usd ?? 0) + (usd ?? 0),
              ...unmeasured,
              rev: today.rev + 1,
            },
          },
        }
  const { matchedCount } = await boxAccountsCollection().updateOne(asRead(account), update)

  return matchedCount === 1
}

function changed() {
  return new AppError(409, 'box_account_in_use', 'Account usage changed. Review the account again.')
}

export async function removeBoxAccount(account: BoxAccount): Promise<void> {
  if (!(await boxAccountsCollection().deleteOne(asRead(account))).deletedCount) throw changed()
}

/** The key, for the provider's driver only; never for a response, a log or an error. */
export async function boxAccountKey(
  teamId: string,
  id: string,
  expected?: Pick<BoxAccount, 'provider' | 'updatedAt'>,
): Promise<string> {
  const row = await boxAccountsCollection().findOne({
    _id: id,
    teamId,
    ...(expected
      ? {
          provider: expected.provider,
          updatedAt: expected.updatedAt,
          keyRejectedAt: { $exists: false },
        }
      : {}),
  })

  if (!row) throw new AppError(404, 'box_account_not_found', 'No such account in this team.')

  return open(row)
}
