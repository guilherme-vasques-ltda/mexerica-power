import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { personalCredentials } from '@/models'

import { personalNameSource } from './connection-name-sources'
import { connectionNames } from './connection-names'
import { gmailDisplayNames, gmailGenericEnabled } from './gmail-generic'
import { gmailNameKey, normalizeGmailName } from './gmail-policy'

import type { PersonalCredential } from '@/models'
import type { ClientSession, Filter } from 'mongodb'

type Legacy = { teamId: string; accountId: string | null; frozenAt: Date }
type OwnerState = { _id: string; revision: number; legacy?: Legacy[] }
type Account = Pick<PersonalCredential, '_id' | 'login' | 'teamId' | 'mexericaGmailName'>
const owners = () => db().collection<OwnerState>('mexerica_gmail_account_owners')
const scope = (userId: string, teamId?: string): Filter<PersonalCredential> => ({
  provider: 'gmail',
  userId,
  ...(teamId === undefined ? {} : { teamId }),
})

/** Whether the person connected a Gmail account in this team, whatever is switched on in the server. */
export const hasGmailAccount = async (userId: string, teamId: string) =>
  !!(await personalCredentials().findOne(scope(userId, teamId), { projection: { _id: 1 } }))

export const gmailAccountsEnabled = () => config.byos.mexericaGmailAccounts

async function lockedOwner(userId: string, session: ClientSession): Promise<OwnerState> {
  return (await owners().findOneAndUpdate(
    { _id: userId },
    { $inc: { revision: 1 } },
    { returnDocument: 'after', session },
  ))!
}

async function withGmailOwner(userId: string, body: (session: ClientSession) => Promise<void>) {
  await owners().updateOne({ _id: userId }, { $setOnInsert: { revision: 0 } }, { upsert: true })
  await withTransaction(body)
}

async function freezeLegacy(
  owner: OwnerState,
  teamId: string,
  accounts: { _id: ObjectId }[],
  session: ClientSession,
): Promise<Legacy> {
  const frozen = owner.legacy?.find((entry) => entry.teamId === teamId)

  if (frozen) return frozen
  const accountId = accounts.length === 1 ? accounts[0]!._id.toHexString() : null
  const legacy = { teamId, accountId, frozenAt: new Date() }

  await owners().updateOne({ _id: owner._id }, { $push: { legacy } }, { session })

  return legacy
}

export async function legacyGmailAccount(
  userId: string,
  teamId: string,
): Promise<Legacy | undefined> {
  const existing = (await owners().findOne({ _id: userId }))?.legacy?.find(
    (entry) => entry.teamId === teamId,
  )

  if (existing) return existing
  if (!gmailAccountsEnabled()) return undefined
  let legacy: Legacy = { teamId, accountId: null, frozenAt: new Date() }

  if (!(await personalCredentials().findOne(scope(userId, teamId), { projection: { _id: 1 } }))) {
    return legacy
  }

  await withGmailOwner(userId, async (session) => {
    const owner = await lockedOwner(userId, session)
    const current = await personalCredentials()
      .find(scope(userId, teamId), { projection: { _id: 1 }, session })
      .toArray()

    legacy = await freezeLegacy(owner, teamId, current, session)
  })

  return legacy
}

export async function saveScopedGmail(
  userId: string,
  teamId: string,
  save: (session?: ClientSession) => Promise<PersonalCredential | null>,
): Promise<PersonalCredential | null> {
  if (!gmailAccountsEnabled()) {
    const owner = await owners().findOne({ _id: userId })

    if (!owner?.legacy?.some((entry) => entry.teamId === teamId)) return save()
  }
  let previous: PersonalCredential | null = null

  await withGmailOwner(userId, async (session) => {
    const owner = await lockedOwner(userId, session)
    const accounts = await personalCredentials()
      .find(scope(userId, teamId), { projection: { _id: 1 }, session })
      .toArray()

    await freezeLegacy(owner, teamId, accounts, session)
    previous = await save(session)
  })

  return previous
}

export async function gmailAccountSummaries(userId: string, teamId: string) {
  if (gmailGenericEnabled()) {
    const [names, rows] = await Promise.all([
      gmailDisplayNames(userId),
      personalCredentials()
        .find(scope(userId, teamId), { projection: { login: 1 } })
        .sort({ createdAt: 1, _id: 1 })
        .toArray(),
    ])

    return rows.map(({ _id, login }) => ({
      id: _id.toHexString(),
      login,
      displayName: names.get(_id.toHexString()) ?? login,
    }))
  }

  const summaries = (rows: Account[]) =>
    rows
      .filter((row) => row.teamId === teamId)
      .map(({ _id, login, mexericaGmailName }) => ({
        id: _id.toHexString(),
        login,
        displayName: mexericaGmailName!,
      }))
  const load = (session?: ClientSession) =>
    personalCredentials()
      .find(scope(userId), { projection: { login: 1, teamId: 1, mexericaGmailName: 1 }, session })
      .sort({ createdAt: 1, _id: 1 })
      .toArray()
  let accounts = await load()

  if (!accounts.some((account) => !account.mexericaGmailName)) return summaries(accounts)
  await withGmailOwner(userId, async (session) => {
    await lockedOwner(userId, session)
    accounts = await load(session)
    const used = new Set(
      accounts.flatMap((row) =>
        row.mexericaGmailName ? [gmailNameKey(row.mexericaGmailName)] : [],
      ),
    )
    let number = 0

    for (const account of accounts) {
      if (account.mexericaGmailName) continue
      let name: string

      do {
        name = `Gmail ${++number}`
      } while (used.has(gmailNameKey(name)))
      used.add(gmailNameKey(name))
      account.mexericaGmailName = name
      await personalCredentials().updateOne(
        { ...scope(userId), _id: account._id },
        { $set: { mexericaGmailName: name } },
        { session },
      )
    }
  })

  return summaries(accounts)
}

export async function renameGmailAccount(
  userId: string,
  teamId: string,
  id: string,
  input: string,
) {
  const name = normalizeGmailName(input)
  const _id = ObjectId.createFromHexString(id)

  if (gmailGenericEnabled()) {
    await renameGenericGmail(userId, teamId, _id, name)

    return
  }

  await withGmailOwner(userId, async (session) => {
    await lockedOwner(userId, session)
    const rows = await personalCredentials()
      .find(scope(userId), { projection: { teamId: 1, mexericaGmailName: 1 }, session })
      .toArray()

    if (!rows.some((row) => row._id.equals(_id) && row.teamId === teamId)) {
      throw new AppError(404, 'not_found', 'Gmail account not found')
    }
    if (
      rows.some(
        (row) =>
          !row._id.equals(_id) &&
          row.mexericaGmailName &&
          gmailNameKey(row.mexericaGmailName) === gmailNameKey(name),
      )
    ) {
      throw new AppError(
        409,
        'gmail_name_in_use',
        'You already use this name for another Gmail account',
      )
    }
    await personalCredentials().updateOne(
      { ...scope(userId, teamId), _id },
      { $set: { mexericaGmailName: name } },
      { session },
    )
  })
}

/** An older app renames on the generic names; it sends no revision, so the current one is used. */
async function renameGenericGmail(userId: string, teamId: string, _id: ObjectId, name: string) {
  const owned = await personalCredentials().findOne(
    { ...scope(userId, teamId), _id },
    { projection: { _id: 1 } },
  )
  const source = personalNameSource('gmail', userId)

  if (!owned || !source) throw new AppError(404, 'not_found', 'Gmail account not found')
  const nameScope = `personal:${userId}:gmail`
  const current = (await connectionNames(nameScope, source.label, source.load)).find(
    (row) => row.id === id(_id),
  )

  if (!current) throw new AppError(404, 'not_found', 'Gmail account not found')
  try {
    await connectionNames(nameScope, source.label, source.load, {
      id: current.id,
      name,
      revision: current.revision,
    })
  } catch (error) {
    if (error instanceof AppError && error.code === 'connection_name_unavailable') {
      throw new AppError(
        409,
        'gmail_name_in_use',
        'You already use this name for another Gmail account',
      )
    }
    throw error
  }
}

const id = (value: ObjectId) => value.toHexString()

export async function removeGmailAccountMetadata(userId: string) {
  await owners().deleteOne({ _id: userId })
}
