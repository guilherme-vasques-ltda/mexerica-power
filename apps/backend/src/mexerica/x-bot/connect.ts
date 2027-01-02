// Signing in to X: once by an instance admin for the bot account, or by a person to link their own
// X account. Each start is tied to the browser that began it (a one-time cookie) and, for the bot,
// to an admin session still valid when X sends the browser back, or, when the admin started it from
// the app with a ticket, to an admin still in the admin team.
import { randomBytes } from 'node:crypto'

import { logEvent } from '@/lib/observability'
import { sha256Hex } from '@/mexerica/sha256-hex'

import { openSessionValue, sealSessionValue } from '../whatsapp/session-crypto'

import { sealTokens } from './bot-access'
import { authorizeUrl, botScopes, LINK_SCOPES, pkcePair } from './x-api'

import type { XLinkStore } from './links'
import type { BotTokenStore, PendingConnection } from './token-store'
import type { XClient } from './x-api'
import type { SessionSealKeys } from '../whatsapp/session-crypto'

const START_TTL_MS = 10 * 60 * 1000
/** A bot ticket is short: the admin opens it right after asking for it. */
const BOT_TICKET_TTL_MS = 5 * 60 * 1000
const VERIFIER_CONTEXT = 'mexerica-x-bot:verifier'

export type ConnectDeps = {
  store: BotTokenStore
  links: XLinkStore
  client: Pick<XClient, 'exchangeCode' | 'me'>
  keys: () => SessionSealKeys
  clientId: string
  redirectUri: string
  /** The bot's handle, and its permanent X id when configured. */
  username: string
  botUserId?: string
  like: boolean
  now?: () => Date
}

export const hashBinding = (binding: string) => sha256Hex(binding)
const newSecret = () => randomBytes(32).toString('base64url')

function urlFor(deps: ConnectDeps, pending: PendingConnection): string {
  return authorizeUrl({
    clientId: deps.clientId,
    redirectUri: deps.redirectUri,
    state: pending._id,
    challenge: pending.challenge,
    scopes: pending.purpose === 'bot' ? botScopes(deps.like) : LINK_SCOPES,
  })
}

async function addStart(
  deps: ConnectDeps,
  purpose: PendingConnection['purpose'],
  userId: string,
  binding?: string,
  ticket = false,
): Promise<PendingConnection> {
  const now = deps.now?.() ?? new Date()
  const { verifier, challenge } = pkcePair()
  const pending: PendingConnection = {
    _id: newSecret(),
    purpose,
    userId,
    verifier: sealSessionValue(deps.keys(), VERIFIER_CONTEXT, verifier),
    challenge,
    ...(binding ? { bindingHash: hashBinding(binding) } : {}),
    ...(ticket ? { ticket: true as const } : {}),
    expiresAt: new Date(now.getTime() + (ticket ? BOT_TICKET_TTL_MS : START_TTL_MS)),
  }

  await deps.store.addPending(pending)

  return pending
}

/** The admin's start: tied at once to their browser by the cookie the POST answer sets. */
export async function startBotConnection(
  deps: ConnectDeps,
  adminUserId: string,
): Promise<{ authorizeUrl: string; binding: string }> {
  const binding = newSecret()
  const pending = await addStart(deps, 'bot', adminUserId, binding)

  return { authorizeUrl: urlFor(deps, pending), binding }
}

/** A person's start, made from the extension: a ticket their browser opens once to claim it. */
export async function startLink(deps: ConnectDeps, userId: string): Promise<string> {
  return (await addStart(deps, 'link', userId))._id
}

/** The admin's start from the app's admin panel: a short ticket their browser opens once. */
export async function startBotTicket(deps: ConnectDeps, adminUserId: string): Promise<string> {
  return (await addStart(deps, 'bot', adminUserId, undefined, true))._id
}

/** The browser that opens the ticket first owns the start; any later one gets nothing. */
async function claimTicket(
  deps: ConnectDeps,
  ticket: string,
  purpose: PendingConnection['purpose'],
): Promise<{ authorizeUrl: string; binding: string } | null> {
  const binding = newSecret()
  const pending = await deps.store.claimPending(
    ticket,
    purpose,
    hashBinding(binding),
    deps.now?.() ?? new Date(),
  )

  return pending ? { authorizeUrl: urlFor(deps, pending), binding } : null
}

export const claimLink = (deps: ConnectDeps, ticket: string) => claimTicket(deps, ticket, 'link')
export const claimBotTicket = (deps: ConnectDeps, ticket: string) =>
  claimTicket(deps, ticket, 'bot')

export type ConnectOutcome =
  | 'connected'
  | 'linked'
  | 'expired'
  | 'other_browser'
  | 'not_admin'
  | 'wrong_account'
  | 'in_use'
  | 'failed'

async function stillAdmin(
  pending: PendingConnection,
  args: {
    adminUserId: () => Promise<string | null>
    isAdmin: (userId: string) => Promise<boolean>
  },
): Promise<boolean> {
  if (pending.ticket) return await args.isAdmin(pending.userId)

  return (await args.adminUserId()) === pending.userId
}

export async function finishConnection(
  deps: ConnectDeps,
  args: {
    state: string
    code: string
    binding?: string
    adminUserId: () => Promise<string | null>
    /** For a bot start made with a ticket: whether its admin is still an admin. */
    isAdmin: (userId: string) => Promise<boolean>
  },
): Promise<ConnectOutcome> {
  const now = deps.now ?? (() => new Date())
  const pending = await deps.store.takePending(args.state, now())

  if (!pending) return 'expired'
  if (!args.binding || !pending.bindingHash || hashBinding(args.binding) !== pending.bindingHash)
    return 'other_browser'
  if (pending.purpose === 'bot' && !(await stillAdmin(pending, args))) return 'not_admin'
  try {
    const keys = deps.keys()
    const verifier = openSessionValue(keys, VERIFIER_CONTEXT, pending.verifier).plaintext
    const tokens = await deps.client.exchangeCode(args.code, verifier, deps.redirectUri)
    const me = await deps.client.me(tokens.accessToken)

    if (pending.purpose === 'link') {
      const saved = await deps.links.save({
        _id: pending.userId,
        xUserId: me.id,
        username: me.username,
        linkedAt: now(),
      })

      logEvent('info', 'mexerica_x_link_saved', { saved })

      return saved ? 'linked' : 'in_use'
    }
    const current = await deps.store.read()
    const expectedId = deps.botUserId ?? current?.botUserId

    if (me.username.toLowerCase() !== deps.username || (expectedId && me.id !== expectedId)) {
      logEvent('warn', 'mexerica_x_bot_wrong_account', { expected: deps.username })

      return 'wrong_account'
    }
    await deps.store.connect({
      ...sealTokens(keys, tokens),
      botUserId: me.id,
      username: me.username,
      status: 'connected',
      connectedAt: now(),
      connectedBy: pending.userId,
      updatedAt: now(),
    })
    logEvent('info', 'mexerica_x_bot_connected', { username: me.username })

    return 'connected'
  } catch (error) {
    logEvent('error', 'mexerica_x_bot_connect_failed', {
      kind: (error as { kind?: string }).kind ?? 'unknown',
    })

    return 'failed'
  }
}
