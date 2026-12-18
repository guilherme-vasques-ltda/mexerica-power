// The bot's access token, refreshed when it is about to expire. X rotates the refresh token on every
// use, so one process at a time refreshes (a lock on the row) and the new pair is written in the same
// update that frees the lock. A refresh X refuses leaves the bot waiting for a new connection.
import { randomUUID } from 'node:crypto'

import { logEvent } from '@/lib/observability'

import { openSessionValue, sealSessionValue } from '../whatsapp/session-crypto'
import { XApiError } from './x-api'

import type { SessionSealKeys } from '../whatsapp/session-crypto'
import type { BotTokenStore } from './token-store'
import type { XClient, XTokens } from './x-api'

const EARLY_MS = 60_000
const LOCK_MS = 30_000
const WAIT_MS = 1_000
const ATTEMPTS = 6

export const ACCESS_CONTEXT = 'mexerica-x-bot:access'
export const REFRESH_CONTEXT = 'mexerica-x-bot:refresh'

export type BotAccessDeps = {
  store: BotTokenStore
  client: Pick<XClient, 'refresh'>
  keys: () => SessionSealKeys
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
  holder?: string
}

export type BotAccess = { token: string; botUserId: string; version: number }

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** The alert an operator sees in the logs; the admin status route shows the same state. */
export function alertReconnect(reason: string) {
  logEvent('error', 'mexerica_x_bot_reconnect_needed', {
    reason,
    action: 'An instance admin opens /admin/mexerica/x-bot/connect and signs in as the bot',
  })
}

export function sealTokens(keys: SessionSealKeys, tokens: XTokens) {
  return {
    access: sealSessionValue(keys, ACCESS_CONTEXT, tokens.accessToken),
    refresh: sealSessionValue(keys, REFRESH_CONTEXT, tokens.refreshToken),
    accessExpiresAt: new Date(tokens.expiresAt),
  }
}

export async function botAccess(deps: BotAccessDeps): Promise<BotAccess | null> {
  const now = deps.now ?? (() => new Date())
  const sleep = deps.sleep ?? pause
  const holder = deps.holder ?? randomUUID()

  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const row = await deps.store.read()

    if (row?.status !== 'connected') return null
    let keys: SessionSealKeys

    try {
      keys = deps.keys()
      if (row.accessExpiresAt.getTime() - now().getTime() > EARLY_MS) {
        return {
          token: openSessionValue(keys, ACCESS_CONTEXT, row.access).plaintext,
          botUserId: row.botUserId,
          version: row.version,
        }
      }
    } catch {
      await deps.store.markNeedsReconnect(row.version, 'token_key', now())
      alertReconnect('token_key')

      return null
    }
    const at = now()

    if (
      !(await deps.store.claimRefresh(row.version, holder, new Date(at.getTime() + LOCK_MS), at))
    ) {
      await sleep(WAIT_MS)
      continue
    }
    let tokens: XTokens

    try {
      tokens = await deps.client.refresh(
        openSessionValue(keys, REFRESH_CONTEXT, row.refresh).plaintext,
      )
    } catch (error) {
      if (!(error instanceof XApiError) || error.kind === 'auth') {
        const reason = error instanceof XApiError ? 'refresh_refused' : 'token_key'

        await deps.store.markNeedsReconnect(row.version, reason, now())
        alertReconnect(reason)

        return null
      }
      await deps.store.release(holder)
      throw error
    }
    if (!(await deps.store.saveRefreshed(row.version, holder, sealTokens(keys, tokens), now()))) {
      // The lock ran out before the write: the pair X just issued is lost and the stored one is spent.
      logEvent('error', 'mexerica_x_bot_refresh_lost', { reason: 'lock_expired' })
    }

    return { token: tokens.accessToken, botUserId: row.botUserId, version: row.version + 1 }
  }

  return null
}
