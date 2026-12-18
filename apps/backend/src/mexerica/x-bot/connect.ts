// The one-time connection of the bot account: an instance admin starts it, signs in to X as the bot
// and X sends them back to the fixed callback. Only the configured account is kept.
import { randomBytes } from 'node:crypto'

import { logEvent } from '@/lib/observability'

import { sealTokens } from './bot-access'
import { authorizeUrl, pkcePair } from './x-api'

import type { SessionSealKeys } from '../whatsapp/session-crypto'
import type { BotTokenStore } from './token-store'
import type { XClient } from './x-api'

const START_TTL_MS = 10 * 60 * 1000

export type ConnectDeps = {
  store: BotTokenStore
  client: Pick<XClient, 'exchangeCode' | 'me'>
  keys: () => SessionSealKeys
  clientId: string
  redirectUri: string
  username: string
  now?: () => Date
}

export async function startConnection(deps: ConnectDeps, adminUserId: string): Promise<string> {
  const now = deps.now?.() ?? new Date()
  const state = randomBytes(32).toString('base64url')
  const { verifier, challenge } = pkcePair()

  deps.keys()
  await deps.store.addPending({
    _id: state,
    verifier,
    adminUserId,
    expiresAt: new Date(now.getTime() + START_TTL_MS),
  })

  return authorizeUrl({ clientId: deps.clientId, redirectUri: deps.redirectUri, state, challenge })
}

export type ConnectOutcome = 'connected' | 'expired' | 'wrong_account' | 'failed'

export async function finishConnection(
  deps: ConnectDeps,
  state: string,
  code: string,
): Promise<ConnectOutcome> {
  const now = deps.now ?? (() => new Date())
  const pending = await deps.store.takePending(state, now())

  if (!pending) return 'expired'
  try {
    const tokens = await deps.client.exchangeCode(code, pending.verifier, deps.redirectUri)
    const me = await deps.client.me(tokens.accessToken)

    if (me.username.toLowerCase() !== deps.username) {
      logEvent('warn', 'mexerica_x_bot_wrong_account', { expected: deps.username })

      return 'wrong_account'
    }
    await deps.store.connect({
      ...sealTokens(deps.keys(), tokens),
      botUserId: me.id,
      username: me.username,
      status: 'connected',
      connectedAt: now(),
      connectedBy: pending.adminUserId,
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
