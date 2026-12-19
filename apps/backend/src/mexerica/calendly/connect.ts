// Connecting a Calendly account with a pasted key: Calendly confirms the key first, then it is
// sealed for its record. The same Calendly account pasted again gets the new key in its place.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { sealCalendar } from '../google-calendar/seal'

import { CalendlyApiError, calendlyCall, currentUser, organizationAdmin } from './api'
import {
  accountsOf,
  accountView,
  DEFAULT_NAME,
  freeName,
  MAX_ACCOUNTS,
  notFound,
} from './connections'
import { calendlyConnections, ready, tokenContext } from './store'

import type { CalendlyFetch, CalendlyUser } from './api'
import type { CalendlyAccountView, CalendlyDeps, Owner } from './connections'
import type { CalendlyConnection } from './store'

const KEY = /^[A-Za-z0-9._~+/=-]{20,4096}$/u
const USER_PREFIX = 'https://api.calendly.com/users/'

const invalidKey = () =>
  new AppError(400, 'calendly_key_invalid', 'Calendly did not accept this key')

const isDuplicate = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000

/** The account the key belongs to, as Calendly confirms it. */
async function confirmKey(token: string, fetchImpl?: CalendlyFetch): Promise<CalendlyUser> {
  let user: CalendlyUser | undefined

  try {
    user = await currentUser(token, fetchImpl)
  } catch (error) {
    if (error instanceof CalendlyApiError && error.status === 403) {
      throw new AppError(400, 'calendly_missing_permission', 'This key cannot read the account', {
        scopes: ['users:read'],
      })
    }
    if (error instanceof CalendlyApiError && error.status === 401) throw invalidKey()
  }
  if (typeof user?.uri !== 'string' || !user.uri.startsWith(USER_PREFIX)) {
    throw new AppError(502, 'calendly_failed', 'Calendly did not answer')
  }

  return user
}

/** Reads the key may not do, by a harmless read of each; a write is only learned on use. */
async function missingReads(token: string, user: string, fetchImpl?: CalendlyFetch) {
  const missing: string[] = []

  for (const [scope, path] of [
    ['event_types:read', '/event_types'],
    ['scheduled_events:read', '/scheduled_events'],
  ] as const) {
    try {
      await calendlyCall(token, 'GET', path, { query: { user, count: 1 }, fetch: fetchImpl })
    } catch (error) {
      if (!(error instanceof CalendlyApiError)) continue
      if (error.status === 401) throw invalidKey()
      if (error.status === 403) missing.push(scope)
    }
  }

  return missing
}

async function replaceKey(existing: CalendlyConnection, token: string, fields: object) {
  const updated = await calendlyConnections().findOneAndUpdate(
    { _id: existing._id },
    { $set: { ...fields, token: sealCalendar(token, tokenContext(existing)) } },
    { returnDocument: 'after' },
  )

  if (!updated) throw notFound()
  logEvent('info', 'mexerica.calendly.connected', { again: true })

  return accountView(updated)
}

/** Inserts a new account; false when the same Calendly account was added meanwhile. */
async function insertAccount(row: CalendlyConnection): Promise<boolean> {
  try {
    await calendlyConnections().insertOne(row)
    logEvent('info', 'mexerica.calendly.connected', { again: false })

    return true
  } catch (error) {
    if (isDuplicate(error)) return false
    throw error
  }
}

/** Connects the account of a pasted key, or gives an account already there the new key. */
export async function connectAccount(
  owner: Owner,
  key: string,
  deps: CalendlyDeps = {},
): Promise<CalendlyAccountView> {
  const token = key.trim()

  if (!KEY.test(token)) throw invalidKey()
  const user = await confirmKey(token, deps.fetch)
  const now = new Date()
  const fields = {
    calendlyName: (user.name ?? '').slice(0, 200),
    email: (user.email ?? '').slice(0, 254),
    timezone: user.timezone ?? null,
    schedulingUrl: user.scheduling_url ?? null,
    tokenTail: token.slice(-4),
    status: 'active' as const,
    missingScopes: await missingReads(token, user.uri, deps.fetch),
    orgAdmin: await organizationAdmin(token, user, deps.fetch),
    organization: user.current_organization ?? null,
    updatedAt: now,
  }

  await ready()
  for (let attempt = 0; attempt < 2; attempt++) {
    const existing = await calendlyConnections().findOne({ ...owner, calendlyUser: user.uri })

    if (existing) return replaceKey(existing, token, fields)
    const accounts = await accountsOf(owner)

    if (accounts.length >= MAX_ACCOUNTS) {
      throw new AppError(409, 'calendly_too_many', 'At most 10 Calendly accounts')
    }
    const _id = new ObjectId()
    const row: CalendlyConnection = {
      _id,
      ...owner,
      calendlyUser: user.uri,
      name: freeName(
        DEFAULT_NAME,
        accounts.map((each) => each.name),
      ),
      token: sealCalendar(token, tokenContext({ _id })),
      bots: [],
      createdAt: now,
      ...fields,
    }

    if (await insertAccount(row)) return accountView(row)
  }
  throw new AppError(409, 'calendly_busy', 'Try again')
}
