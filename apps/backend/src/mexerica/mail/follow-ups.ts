// A private, read-only preview while the person has their Tower open. A card is a projection of a
// single watched message, never a push or a new chat turn. No text, addresses or drafts are saved.
import { config } from '@/config'

import { mayInterrupt, DAY } from '../berga/brief-policy'
import { readPreferences } from '../berga/brief-store'
import { silencedUntilOf } from '../silence/store'

import { getAccount, mailAccounts, owned } from './accounts'
import { mailErrors } from './errors'
import { gmailId, inspectThread, sourcePeer } from './follow-up-policy'
import { headerOf } from './gmail-message'
import { runMail } from './plugin'

import type { GmailRow } from './accounts'
import type { FollowUp, FollowUpAction } from './follow-up-policy'
import type { GmailConnection } from './gmail-connection'
import type { GmailMessage } from './gmail-message'
import type { MailRun, MailScope } from './plugin'

const MAX_ACTIVE = 5
const MAX_DAYS = 180
const fields =
  'id,threadId,internalDate,labelIds,payload(headers,mimeType,body/data,parts(mimeType,filename,headers,body/data))'

type Context = {
  scope: MailScope
  run: MailRun
  connection: Pick<GmailConnection, 'ask' | 'switchedOff'>
  now: () => Date
}
export const followUpsEnabled = () => config.mexericaMail.followUps

function account(scope: MailScope, row: GmailRow) {
  return {
    ...owned(scope),
    _id: row._id,
    provider: 'gmail' as const,
    revision: row.revision,
    status: 'connected' as const,
    'direct.secret': { $exists: true },
    'direct.access': 'read',
  }
}

async function allowed(ctx: Context, row: GmailRow, revision: number, quiet: boolean) {
  await ctx.run.guard()
  if (!followUpsEnabled() || (await ctx.connection.switchedOff(ctx.scope))) return false
  const { preferences, revisions } = await readPreferences(ctx.scope)

  if (!preferences.email || revision !== revisions.email) return false
  if (
    quiet &&
    !mayInterrupt(preferences, ctx.now(), await silencedUntilOf(ctx.scope.userId, ctx.now()))
  )
    return false

  return !!(await mailAccounts().findOne(account(ctx.scope, row), { projection: { _id: 1 } }))
}

/** Optimistic versioning prevents a simultaneous edit, cancellation or reconnection being undone. */
async function replace(scope: MailScope, row: GmailRow, items: FollowUp[]) {
  const result = await mailAccounts().updateOne(
    { ...account(scope, row), followUpVersion: row.followUpVersion ?? { $exists: false } },
    { $set: { followUps: items, followUpVersion: crypto.randomUUID() } },
  )

  if (!result.matchedCount) throw mailErrors.notFound()
}

function future(value: string, now: number) {
  const delta = Date.parse(value) - now

  if (!(delta > 0 && delta <= MAX_DAYS * DAY)) throw mailErrors.notFound()
}

async function create(
  ctx: Context,
  row: GmailRow,
  action: Extract<FollowUpAction, { action: 'save' }>,
) {
  const now = ctx.now().getTime()

  future(action.dueAt, now)
  const { revisions } = await readPreferences(ctx.scope)

  if (!(await allowed(ctx, row, revisions.email, false))) throw mailErrors.readNeeded()
  const message = (await ctx.connection.ask(row, ctx.run, {
    method: 'GET',
    path: '/messages/' + action.messageId,
    query: { format: 'metadata', fields: 'id,threadId,labelIds,internalDate,payload/headers' },
  })) as GmailMessage

  if (
    message.id !== action.messageId ||
    !message.threadId ||
    !gmailId.test(message.threadId) ||
    sourcePeer(message, row.address, action.mode) !== action.peer
  )
    throw mailErrors.notFound()
  if (
    action.mode === 'approval' &&
    !headerOf(message.payload, 'subject').split(/\D+/u).includes(action.reference)
  )
    throw mailErrors.notFound()
  if (!(await allowed(ctx, row, revisions.email, false))) throw mailErrors.readNeeded()
  const due = Date.parse(action.dueAt)

  return {
    messageId: message.id,
    threadId: message.threadId,
    version: crypto.randomUUID(),
    consent: revisions.email,
    mode: action.mode,
    ...(action.mode === 'approval' ? { reference: action.reference } : {}),
    timeZone: action.timeZone,
    dueAt: action.dueAt,
    nextAt: new Date(action.mode === 'mine' ? Math.max(now, due - 3600000) : due).toISOString(),
  }
}

async function change(ctx: Context, action: Exclude<FollowUpAction, { action: 'list' }>) {
  const row = await getAccount(ctx.scope, action.accountId)

  if (row.provider !== 'gmail' || !row.direct?.secret) throw mailErrors.notFound()
  const items = row.followUps ?? []
  const current = items.find((item) => item.messageId === action.messageId)

  if (current?.version !== action.version) throw mailErrors.notFound()
  const rest = items.filter((item) => item !== current)

  if (action.action === 'save') {
    if (rest.length >= MAX_ACTIVE) throw mailErrors.busy()
    rest.push(await create(ctx, row, action))
  } else if (action.action === 'snooze') {
    if (!current) throw mailErrors.notFound()
    future(action.until, ctx.now().getTime())
    rest.push({ ...current, nextAt: action.until, version: crypto.randomUUID() })
  }
  await ctx.run.guard()
  await replace(ctx.scope, row, rest)

  return { ok: true }
}

async function check(ctx: Context, row: GmailRow, item: FollowUp) {
  const { scope } = ctx

  if (
    !(await allowed(ctx, row, item.consent, true)) ||
    !(await mailAccounts().findOne(
      { ...account(scope, row), 'followUps.version': item.version },
      { projection: { _id: 1 } },
    ))
  )
    return
  const { messageId, mode, reference, dueAt, timeZone, nextAt, version } = item
  const card = {
    accountId: row._id,
    address: row.address,
    messageId,
    mode,
    reference,
    dueAt,
    timeZone,
    nextAt,
    version,
  }

  if (Date.parse(item.nextAt) > ctx.now().getTime()) return { ...card, state: 'scheduled' as const }
  try {
    const thread = await ctx.connection.ask(row, ctx.run, {
      method: 'GET',
      path: '/threads/' + item.threadId,
      query: { format: 'full', fields: 'id,messages(' + fields + ')' },
    })

    if (thread.id !== item.threadId || !Array.isArray(thread.messages))
      return { ...card, state: 'unavailable' as const }
    const result = inspectThread(item, row.address, thread.messages)

    if (result.state === 'closed') {
      await mailAccounts().updateOne(
        { ...account(scope, row), 'followUps.version': version },
        { $pull: { followUps: { version } }, $set: { followUpVersion: crypto.randomUUID() } },
      )

      return
    }

    return { ...card, ...result }
  } catch {
    return { ...card, state: 'unavailable' as const }
  }
}

async function list(ctx: Context) {
  const { scope } = ctx
  const rows = await mailAccounts()
    .find({ ...owned(scope), provider: 'gmail', 'followUps.0': { $exists: true } })
    .toArray()
  const cards = await Promise.all(
    rows.flatMap((row) =>
      row.provider === 'gmail'
        ? (row.followUps ?? []).map(async (item) => ({
            row,
            item,
            card: await check(ctx, row, item),
          }))
        : [],
    ),
  )
  const result = []

  for (const { row, item, card } of cards) {
    // Another device can revoke consent, snooze or dismiss during the provider call.
    if (
      card &&
      (await allowed(ctx, row, item.consent, true)) &&
      (await mailAccounts().findOne(
        { ...account(scope, row), 'followUps.version': item.version },
        { projection: { _id: 1 } },
      ))
    )
      result.push(card)
  }

  return { items: result.toSorted((a, b) => Date.parse(a.nextAt) - Date.parse(b.nextAt)) }
}

export function followUps(
  scope: MailScope,
  action: FollowUpAction,
  connection: Context['connection'],
  now = () => new Date(),
) {
  if (!followUpsEnabled()) throw mailErrors.notFound()

  return runMail(scope, async (run) => {
    const ctx = { scope, run, connection, now }

    return action.action === 'list' ? list(ctx) : change(ctx, action)
  })
}
