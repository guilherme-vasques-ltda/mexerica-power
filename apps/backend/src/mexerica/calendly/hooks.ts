// Calendly's booking notices for one account: a subscription at Calendly of the account's own
// user, posting to an opaque path of this server and signed with a key made for it. The path and
// the key are random per account; only the path's hash and the sealed key are kept.
import { randomBytes } from 'node:crypto'

import { logEvent } from '@/lib/observability'
import { sha256Hex } from '@/mexerica/sha256-hex'

import { sealCalendar } from '../google-calendar/seal'

import { withKey } from './access'
import { CalendlyApiError, calendlyCall, CALENDLY_API } from './api'
import { hookBaseUrl, wantsAny } from './notice-state'
import { calendlyConnections, signingContext } from './store'

import type { HookDeps, HookState } from './notice-state'
import type { CalendlyConnection } from './store'
import type { ObjectId } from 'mongodb'

export const HOOK_PATH = '/mexerica-calendly-hooks'
export const hashHookId = (id: string) => sha256Hex(id)

const EVENTS = ['invitee.created', 'invitee.canceled'] as const

/** How often a subscription is asked at Calendly whether it still delivers. */
export const RECHECK_MS = 6 * 60 * 60_000

/** Ends the account's subscription at Calendly; one Calendly already forgot is ended too. */
async function unsubscribe(row: CalendlyConnection, deps: HookDeps): Promise<void> {
  const uri = row.hook?.subscriptionUri

  if (!uri?.startsWith(`${CALENDLY_API}/webhook_subscriptions/`)) return
  try {
    await withKey(row, (token) => calendlyCall(token, 'DELETE', uri, { fetch: deps.fetch }))
  } catch (error) {
    const status = (error as { status?: number }).status

    if (status !== 404) throw error
  }
}

/** A new subscription at Calendly for the account's own user, with a new path and key. */
async function subscribe(row: CalendlyConnection, base: string, deps: HookDeps) {
  if (!row.organization) return null
  const id = randomBytes(32).toString('base64url')
  const signingKey = randomBytes(32).toString('hex')
  const created = (await withKey(row, (token) =>
    calendlyCall(token, 'POST', '/webhook_subscriptions', {
      body: {
        url: `${base}${HOOK_PATH}/${id}`,
        events: EVENTS,
        organization: row.organization,
        user: row.calendlyUser,
        scope: 'user',
        signing_key: signingKey,
      },
      fetch: deps.fetch,
    }),
  )) as { resource?: { uri?: unknown } } | null
  const uri = created?.resource?.uri

  if (typeof uri !== 'string' || !uri.startsWith(`${CALENDLY_API}/webhook_subscriptions/`)) {
    throw new CalendlyApiError(0)
  }

  return {
    idHash: hashHookId(id),
    subscriptionUri: uri,
    signingKey: sealCalendar(signingKey, signingContext(row)),
    checkedAt: new Date(),
  }
}

/** Whether Calendly still delivers to the subscription; null when the key may not ask. */
async function stillDelivers(row: CalendlyConnection, deps: HookDeps): Promise<boolean | null> {
  try {
    const found = (await withKey(row, (token) =>
      calendlyCall(token, 'GET', row.hook!.subscriptionUri, { fetch: deps.fetch }),
    )) as { resource?: { state?: unknown } } | null

    return found?.resource?.state === 'active'
  } catch (error) {
    const status = (error as { status?: number }).status

    if (status === 404) return false
    if (status === 403) return null
    throw error
  }
}

/**
 * Brings the account's subscription in line with what the person wants: made when a notice is on
 * and there is none, ended when every notice is off, made again when Calendly stopped delivering.
 */
export async function syncHook(
  row: CalendlyConnection,
  deps: HookDeps = {},
  now = new Date(),
): Promise<HookState> {
  const state = await reconcile(row, deps, now)

  await calendlyConnections().updateOne(
    { _id: row._id },
    state === 'failed' ? { $set: { hookFailedAt: now } } : { $unset: { hookFailedAt: '' } },
  )

  return state
}

async function reconcile(row: CalendlyConnection, deps: HookDeps, now: Date): Promise<HookState> {
  const base = hookBaseUrl(deps)

  try {
    if (!wantsAny(row) || !base) {
      if (row.hook) {
        await unsubscribe(row, deps).catch(() => {})
        await calendlyConnections().updateOne({ _id: row._id }, { $unset: { hook: '' } })
      }

      return base ? 'off' : 'unavailable'
    }
    if (row.status !== 'active') return 'failed'
    if (row.hook) {
      if (now.getTime() - row.hook.checkedAt.getTime() < RECHECK_MS) return 'on'
      const delivers = await stillDelivers(row, deps)

      if (delivers !== false) {
        await calendlyConnections().updateOne(
          { _id: row._id, 'hook.idHash': row.hook.idHash },
          { $set: { 'hook.checkedAt': now } },
        )

        return 'on'
      }
      await unsubscribe(row, deps).catch(() => {})
      logEvent('info', 'mexerica.calendly.hook_renewed', {})
    }
    const hook = await subscribe(row, base, deps)

    if (!hook) return 'failed'
    const updated = await calendlyConnections().updateOne(
      { _id: row._id, 'hook.idHash': row.hook?.idHash ?? { $exists: false } },
      { $set: { hook } },
    )

    if (updated.matchedCount === 0) {
      await unsubscribe({ ...row, hook }, deps).catch(() => {})
    }

    return 'on'
  } catch (error) {
    logEvent('warn', 'mexerica.calendly.hook_failed', {
      status: (error as { status?: number }).status ?? 0,
    })

    return 'failed'
  }
}

/** One of the person's accounts after its subscription is brought in line, as stored now. */
export async function refreshHook(
  owner: { teamId: string; userId: string },
  id: ObjectId,
  deps: HookDeps = {},
): Promise<CalendlyConnection | null> {
  const row = await calendlyConnections().findOne({ _id: id, ...owner })

  if (!row) return null
  await syncHook(row, deps)

  return calendlyConnections().findOne({ _id: id, ...owner })
}

/** Ends the subscription of an account already removed; Calendly's own copy goes with it. */
export async function dropHook(row: CalendlyConnection, deps: HookDeps = {}): Promise<void> {
  if (row.hook) await unsubscribe(row, deps).catch(() => {})
}

/** Accounts whose subscription is due a check, or that want notices and have none yet. */
export async function syncDueHooks(deps: HookDeps = {}, now = new Date()): Promise<number> {
  if (!hookBaseUrl(deps)) return 0
  const due = await calendlyConnections()
    .find({
      status: 'active',
      organization: { $type: 'string' },
      $or: [
        { 'hook.checkedAt': { $lt: new Date(now.getTime() - RECHECK_MS) } },
        { hook: { $exists: false }, hookFailedAt: { $exists: false } },
        { hook: { $exists: false }, hookFailedAt: { $lt: new Date(now.getTime() - RECHECK_MS) } },
      ],
      $nor: [{ 'notices.booked': false, 'notices.canceled': false, 'notices.rescheduled': false }],
    })
    .limit(20)
    .toArray()

  for (const row of due) await syncHook(row, deps, now)

  return due.length
}
