// Signing in to a mail account with its provider, in the person's browser (MEP-1941).
// The provider's code waits sealed until the app that started comes for it, so tokens exist only
// once that app, that person and that team are all confirmed.
import { createHash, randomBytes, randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { revokeGrant } from '../../google-calendar/google-oauth'
import { forgetGoogleRevocations } from '../../google-direct-revocations'
import { gmailSuspended } from '../../gmail-suspension'
import { currentEntry } from '../../official-mcp/membership'
import {
  accountView,
  getAccount,
  mailAccounts,
  newGmailAccount,
  openFor,
  owned,
  removeAccount,
  saveAccount,
  sealFor,
} from '../accounts'
import { MAIL_ACCESS } from '../contract'
import { mailErrors } from '../errors'

import {
  gmailAccess,
  gmailAuthorizeUrl,
  gmailClient,
  gmailExchange,
  gmailIdentity,
  gmailSignInOffered,
} from './gmail'
import { giveBack, giveBackFrom } from './grants'

import type { GoogleTokens } from '../../google-calendar/google-oauth'
import type {
  CompleteSignInBody,
  MailAccess,
  MailAccount,
  SignInProvider,
  StartedSignIn,
  StartSignInBody,
} from '../contract'
import type { MailRun, MailScope } from '../plugin'
import type { SignInDeps, Tokens } from './grants'
import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { Filter } from 'mongodb'

export const SIGN_INS = 'mexerica_mail_sign_ins'
const PENDING_MS = 10 * 60_000

type SignIn = {
  /** sha256 of the state the provider brings back. */
  _id: string
  teamId: string
  ownerUserId: string
  provider: SignInProvider
  access: MailAccess[]
  displayName: string
  accountId?: string
  /** The person's entry in the team when it started. */
  membership: number
  /** sha256 of the secret the app that started keeps. */
  initiatorHash: string
  verifier: EncryptedSecret
  /** The provider's code, and the sha256 of ours that fetches it. */
  returned?: { code: EncryptedSecret; codeHash: string }
  expiresAt: Date
}

export const mailSignIns = () => db().collection<SignIn>(SIGN_INS)
export const eraseMailSignIns = (filter: Filter<SignIn>) => mailSignIns().deleteMany(filter)

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
const token = () => randomBytes(32).toString('base64url')
let ready: Promise<unknown> | undefined

function indexes() {
  ready ??= Promise.all([
    mailSignIns().createIndex({ teamId: 1, ownerUserId: 1 }),
    mailSignIns().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]).catch((error: unknown) => {
    ready = undefined
    throw error
  })

  return ready
}

const entryOf = async ({ teamId, userId }: MailScope) => {
  const entry = await currentEntry(teamId, userId)

  if (entry === null) throw new AppError(403, 'forbidden', 'Only a member of this team')

  return entry
}

export async function startSignIn(
  scope: MailScope,
  body: StartSignInBody,
  deps: SignInDeps = {},
): Promise<StartedSignIn> {
  const client = gmailClient()

  if (!client || !gmailSignInOffered()) throw mailErrors.gmailOff()
  await indexes()
  const membership = await entryOf(scope)

  if (await gmailSuspended(scope)) throw mailErrors.gmailOff()
  const account = body.accountId ? await getAccount(scope, body.accountId) : undefined

  if (account && account.provider !== body.provider) throw mailErrors.exists()
  const already = account?.provider === 'gmail' ? (account.direct?.access ?? []) : []
  const access = MAIL_ACCESS.filter((each) => body.access.includes(each) || already.includes(each))
  const state = token()
  const verifier = token()
  const _id = sha256(state)
  const expiresAt = new Date((deps.now?.() ?? Date.now()) + PENDING_MS)

  await mailSignIns().deleteMany(owned(scope))
  await mailSignIns().insertOne({
    _id,
    ...owned(scope),
    provider: body.provider,
    access,
    displayName: body.displayName,
    ...(account ? { accountId: account._id } : {}),
    membership,
    initiatorHash: sha256(body.initiator),
    verifier: sealFor(scope, _id, verifier),
    expiresAt,
  })

  return {
    authorizeUrl: gmailAuthorizeUrl(client, { state, verifier, access, address: account?.address }),
    expiresAt: expiresAt.toISOString(),
  }
}

/** The provider's redirect. Anyone can open this address, so it only trades one code for another. */
export async function signInReturned(
  query: { code?: string; state?: string; error?: string },
  deps: SignInDeps = {},
): Promise<{ state: string; code: string } | { error: string }> {
  const { state = '', code = '' } = query
  const expired = { error: 'mail_sign_in_expired' }

  if (!gmailSignInOffered() || !state || state.length > 256) return expired
  const waiting = {
    _id: sha256(state),
    returned: { $exists: false },
    expiresAt: { $gt: new Date(deps.now?.() ?? Date.now()) },
  }

  if (query.error !== undefined) {
    const { deletedCount } = await mailSignIns().deleteOne(waiting)

    return deletedCount ? { error: 'access_denied' } : expired
  }
  if (!code || code.length > 4096) return expired
  const pending = await mailSignIns().findOne(waiting)

  if (!pending) return expired
  const ours = token()
  const scope = { teamId: pending.teamId, userId: pending.ownerUserId }
  const { modifiedCount } = await mailSignIns().updateOne(waiting, {
    $set: { returned: { code: sealFor(scope, pending._id, code), codeHash: sha256(ours) } },
  })

  return modifiedCount ? { state, code: ours } : expired
}

/** Drops tokens of an account never identified, unless that could end a sign-in still in use. */
async function drop(scope: MailScope, tokens: GoogleTokens, deps: SignInDeps) {
  const used = { ownerUserId: scope.userId, direct: { $exists: true } }

  if (!(await mailAccounts().countDocuments(used, { limit: 1 })))
    await revokeGrant(tokens, deps.fetch)
}

/**
 * The app that started comes back for the result. An address already in E-mail keeps its id, and
 * with it the drafts, name and color; from then on it uses this sign-in only.
 */
export async function completeSignIn(
  scope: MailScope,
  { guard }: Pick<MailRun, 'guard'>,
  { state, code, initiator }: CompleteSignInBody,
  deps: SignInDeps = {},
): Promise<MailAccount> {
  const client = gmailClient()

  if (!client) throw mailErrors.gmailOff()
  const pending = await mailSignIns().findOneAndDelete({
    ...owned(scope),
    _id: sha256(state),
    initiatorHash: sha256(initiator),
    'returned.codeHash': sha256(code),
    expiresAt: { $gt: new Date(deps.now?.() ?? Date.now()) },
  })

  if (!pending?.returned) throw mailErrors.signInExpired()
  if ((await entryOf(scope)) !== pending.membership) throw mailErrors.signInExpired()
  if (await gmailSuspended(scope)) throw mailErrors.gmailOff()
  const open = (secret: EncryptedSecret) => openFor<string>(scope, pending._id, secret)
  const tokens = await gmailExchange(
    client,
    { code: open(pending.returned.code), verifier: open(pending.verifier) },
    deps.fetch,
  ).catch(() => {
    throw mailErrors.signInRefused()
  })
  const access = gmailAccess(tokens, pending.access)

  // Without reading, the mailbox does not even say whose it is.
  if (!access.includes('read')) {
    await drop(scope, tokens, deps)
    throw mailErrors.readNeeded()
  }
  const { subject, address } = await gmailIdentity(tokens, deps.fetch).catch(async () => {
    await drop(scope, tokens, deps)
    throw mailErrors.signInRefused()
  })

  try {
    if (pending.accountId) {
      const wanted = await getAccount(scope, pending.accountId)

      if (wanted.address !== address) throw mailErrors.otherAccount()
    }
    const row = await newGmailAccount(scope, { address, displayName: pending.displayName })
    const kept: Tokens = {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: tokens.expiresAt,
    }

    await guard()
    // A revocation still waiting would end this new sign-in too.
    await forgetGoogleRevocations(subject)
    const saved = await saveAccount({
      ...row,
      direct: { subject, access, version: randomUUID(), secret: sealFor(scope, row._id, kept) },
    })

    // Someone who left while this was saved: their removal did not see it.
    if ((await currentEntry(scope.teamId, scope.userId)) !== pending.membership) {
      await giveBackFrom(await removeAccount(scope, saved._id), deps)
      throw mailErrors.notFound()
    }

    return accountView(saved)
  } catch (error) {
    await giveBack(scope, subject, tokens, deps)
    throw error
  }
}

/** Back to the connection in Connectors. The account, its drafts and its name stay. */
export async function leaveDirect(scope: MailScope, id: string, deps: SignInDeps = {}) {
  const before = await mailAccounts().findOneAndUpdate(
    { ...owned(scope), _id: id, direct: { $exists: true } },
    { $unset: { direct: '' }, $set: { status: 'connected' }, $inc: { revision: 1 } },
    { returnDocument: 'before' },
  )

  if (!before) throw mailErrors.notFound()
  await giveBackFrom(before, deps)

  return getAccount(scope, id)
}
