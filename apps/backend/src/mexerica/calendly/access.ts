// Who may do what on one Calendly account, and Calendly's answers as errors the app and the Bot can
// act on. The key is opened here, on the server, only for the call that needs it.
import { AppError } from '@/lib/errors'

import { CalendlyApiError, isCalendlyId } from './api'
import { accountId, notFound, reconnect, tokenOf } from './connections'
import { calendlyConnections } from './store'

import type { Owner } from './connections'
import type { CalendlyConnection } from './store'
import type { ConnectionEffect } from '../connection-policy'

/** The person in the app, or one of their Bots with what it may do. */
export type CalendlyActor = { kind: 'person' } | { kind: 'bot'; botId: string }

export const MAX_WINDOW_DAYS = 62
export const MAX_TIMES_DAYS = 31
const DAY_MS = 24 * 60 * 60_000

export const refused = () =>
  new AppError(
    403,
    'calendly_not_allowed',
    'This Bot is not allowed to do this on that Calendly account. The person allows it on the Calendly page in Connectors.',
  )

/** Whether this actor may do every effect on this account. */
export function allows(row: CalendlyConnection, actor: CalendlyActor, effects: ConnectionEffect[]) {
  if (actor.kind === 'person') return true
  const grant = row.bots.find((each) => each.botId === actor.botId)

  return Boolean(grant && effects.every((effect) => grant.effects.includes(effect)))
}

/** Calendly's answer as an error the app and the Bot can act on; the account learns from it. */
async function failure(row: CalendlyConnection, error: unknown): Promise<AppError> {
  if (error instanceof AppError) return error
  if (!(error instanceof CalendlyApiError)) {
    return new AppError(502, 'calendly_failed', 'Calendly did not answer')
  }
  if (error.status === 401) {
    await calendlyConnections().updateOne(
      { _id: row._id },
      { $set: { status: 'reconnect', updatedAt: new Date() } },
    )

    return reconnect()
  }
  if (error.status === 403 && error.requiredScopes.length > 0) {
    await calendlyConnections().updateOne(
      { _id: row._id },
      { $addToSet: { missingScopes: { $each: error.requiredScopes } } },
    )

    return new AppError(
      403,
      'calendly_missing_permission',
      `The Calendly key lacks the permission ${error.requiredScopes.join(', ')}; the person creates a new key with it`,
      { scopes: error.requiredScopes },
    )
  }
  if (error.status === 403) {
    return new AppError(403, 'calendly_forbidden', 'Calendly does not allow this on that account')
  }
  if (error.status === 404) {
    return new AppError(404, 'calendly_item_not_found', 'This was not found in Calendly')
  }
  if (error.status === 429) {
    return new AppError(429, 'calendly_rate_limited', 'Calendly asked to slow down; try later')
  }
  if (error.status === 400) {
    return new AppError(400, 'calendly_invalid', 'Calendly refused these details')
  }

  return new AppError(502, 'calendly_failed', 'Calendly did not answer')
}

/** Runs one piece of work with the account's key, translating what Calendly answers. */
export async function withKey<T>(
  row: CalendlyConnection,
  work: (token: string) => Promise<T>,
): Promise<T> {
  if (row.status !== 'active') throw reconnect()
  try {
    return await work(tokenOf(row))
  } catch (error) {
    throw await failure(row, error)
  }
}

/** One account of the person that this actor may use for these effects. */
export async function usableAccount(
  owner: Owner,
  id: string,
  actor: CalendlyActor,
  effects: ConnectionEffect[],
): Promise<CalendlyConnection> {
  const row = await calendlyConnections().findOne({ _id: accountId(id), ...owner })

  if (!row) throw notFound()
  if (!allows(row, actor, effects)) throw refused()

  return row
}

export function checkWindow(from: string, to: string, days: number) {
  const start = Date.parse(from)
  const end = Date.parse(to)

  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new AppError(400, 'invalid_request', 'Give a start before the end')
  }
  if (end - start > days * DAY_MS) {
    throw new AppError(400, 'calendly_window', `Ask for at most ${String(days)} days`)
  }

  return { from: new Date(start).toISOString(), to: new Date(end).toISOString() }
}

export function calendlyId(value: string): string {
  const id = value.startsWith('https://') ? (value.split('/').pop() ?? '') : value

  if (!isCalendlyId(id))
    throw new AppError(404, 'calendly_item_not_found', 'This was not found in Calendly')

  return id
}
