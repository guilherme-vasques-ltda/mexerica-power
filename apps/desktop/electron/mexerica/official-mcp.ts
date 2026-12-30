/* eslint-disable max-lines -- the file was at the limit; the Bots chosen at connection add their lines */
import { newBotsBody } from '../../shared/mexerica/bot-access.ts'
import { LOOPBACK_IDS } from '../../shared/mexerica/official-mcp-loopback.ts'
import {
  isAuthorizeUrl,
  isOfficialMcpId,
  newInitiator,
  officialMcpMissing,
  parseOfficialMcpConnection,
  parseOfficialMcpList,
} from '../../shared/mexerica/official-mcp.ts'
import { signedIn } from '../account-request.ts'
import { call } from '../atlas/client.ts'
import { atlasErrorInfo, buildAtlasError } from '../atlas/error.ts'

import { appCallbackUrl } from './app-callback.ts'
import { officialMcpLoopback } from './official-mcp-loopback.ts'

import type { BotAccessChoice } from '../../shared/mexerica/bot-access.ts'
import type {
  OfficialMcpAccessReview,
  OfficialMcpId,
  OfficialMcpProvider,
  OfficialMcpReturn,
} from '../../shared/mexerica/official-mcp.ts'
import type { SignedIn } from '../account-request.ts'

type Loopback = Awaited<ReturnType<typeof officialMcpLoopback>>

const HOST = 'official-mcp-callback'
const PENDING_MS = 10 * 60 * 1000

/**
 * The sign-ins this app instance started, by provider. The initiator is drawn fresh for each one
 * and never leaves main except to the server, so only the instance that started a sign-in can
 * finish it; a newer start replaces the older one, as it does on the server.
 */
const pending = new Map<
  OfficialMcpAccessReview,
  OfficialMcpId,
  {
    account: SignedIn
    teamId: string
    initiator: string
    expiresAt: number
    busy?: boolean
    loopback?: Loopback
  }
>()

function path(teamId: string, provider?: OfficialMcpId) {
  const base = `/teams/${encodeURIComponent(teamId)}/official-mcp`

  return provider ? `${base}/${provider}` : base
}

function prune() {
  const now = Date.now()

  for (const [provider, entry] of pending) {
    if (entry.expiresAt <= now || entry.account.signal.aborted) forget(provider)
  }
}

function forget(provider: OfficialMcpId) {
  pending.get(provider)?.loopback?.close()
  pending.delete(provider)
}

function known(provider: string): OfficialMcpId {
  if (!isOfficialMcpId(provider)) throw new Error('This connector is not known to the app.')

  return provider
}

/** The person's official connectors; null on a server from before them, which hides the cards. */
export async function listOfficialMcp(teamId: string): Promise<OfficialMcpProvider[] | null> {
  try {
    return parseOfficialMcpList(await call('GET', path(teamId), undefined, { noRedirect: true }))
  } catch (err) {
    if (officialMcpMissing(atlasErrorInfo(err))) return null
    throw err
  }
}

/** Which account a sign-in is for: another one, or one of the person's again (by id). */
export type OfficialMcpSignInTarget =
  { add: true; bots?: BotAccessChoice } | { connection: string; privateMedia?: true }

const ACCOUNT_ID = /^[a-f0-9]{24}$/u

function accountId(value: unknown): string {
  if (typeof value !== 'string' || !ACCOUNT_ID.test(value)) throw new Error('Unknown account.')

  return value
}

function signInTarget(target: unknown): OfficialMcpSignInTarget | Record<string, never> {
  if (!target || typeof target !== 'object') return {}
  if ('add' in target && target.add === true)
    return {
      add: true,
      ...('bots' in target && target.bots ? { bots: target.bots as BotAccessChoice } : {}),
    }
  if ('connection' in target)
    return {
      connection: accountId(target.connection),
      ...('privateMedia' in target && target.privateMedia === true
        ? { privateMedia: true as const }
        : {}),
    }

  return {}
}

/** Starts a sign-in and returns the provider's page for the system browser. */
export async function startOfficialMcp(
  teamId: string,
  provider: string,
  acceptBroad?: boolean,
  target?: OfficialMcpSignInTarget,
): Promise<string> {
  const id = known(provider)

  if (id === 'keepa')
    throw buildAtlasError('This connector is not available', 'official_mcp_unavailable')
  const account = await signedIn()
  const initiator = newInitiator()
  const loopback = LOOPBACK_IDS.has(id)
    ? await officialMcpLoopback(
        `${account.api.replace(/\/$/u, '')}/official-mcp/callback/${id}`,
        PENDING_MS,
      )
    : undefined

  try {
    const { authorizeUrl } = await call<{ authorizeUrl?: unknown }>(
      'POST',
      `${path(teamId, id)}/start`,
      {
        initiator,
        ...(acceptBroad === true ? { acceptBroad: true } : {}),
        ...signInTarget(target),
        ...(loopback ? { loopbackPort: loopback.port } : {}),
      },
      { retry: false, account, noRedirect: true },
    )
    const state = isAuthorizeUrl(id, authorizeUrl)
      ? new URL(authorizeUrl).searchParams.get('state')
      : null

    if (!isAuthorizeUrl(id, authorizeUrl) || (loopback && !state)) {
      throw new Error('The server returned a sign-in link the app does not open.')
    }
    if (state) loopback?.expect(state)
    prune()
    forget(id)
    pending.set(id, {
      account,
      teamId,
      initiator,
      expiresAt: Date.now() + PENDING_MS,
      ...(loopback ? { loopback } : {}),
    })

    return authorizeUrl
  } catch (err) {
    loopback?.close()
    throw err
  }
}

function parse(rawUrl: string): URL | null {
  return appCallbackUrl(rawUrl, HOST)
}

export function isOfficialMcpUrl(rawUrl: string): boolean {
  return parse(rawUrl) !== null
}

/**
 * Finishes the sign-in the browser returned from, with the initiator kept here. A return for a
 * sign-in this instance did not start, or one being finished, does nothing on the server.
 */
export async function completeOfficialMcpUrl(rawUrl: string): Promise<OfficialMcpReturn | null> {
  const params = parse(rawUrl)?.searchParams

  if (!params) return null
  prune()
  const provider = params.get('provider')
  const state = params.get('state')
  const code = params.get('code')
  const error = params.get('error')

  if (!isOfficialMcpId(provider)) return { error: error ?? 'official_mcp_not_found' }
  const entry = pending.get(provider)

  if (!entry) return { provider, error: error ?? 'official_mcp_not_found' }
  if (entry.busy) return null
  const { teamId } = entry

  if (error || !state || !code) {
    forget(provider)

    return { teamId, provider, error: error ?? 'official_mcp_not_found' }
  }
  entry.busy = true
  try {
    const connection = parseOfficialMcpConnection(
      await call(
        'POST',
        `${path(teamId, provider)}/complete`,
        { state, code, initiator: entry.initiator },
        { retry: false, account: entry.account, noRedirect: true },
      ),
    )

    return connection
      ? { teamId, provider, connection }
      : { teamId, provider, error: 'complete_failed' }
  } catch (err) {
    return { teamId, provider, error: atlasErrorInfo(err).code ?? 'complete_failed' }
  } finally {
    forget(provider)
  }
}

/** Disconnects; `revoked: false` means the provider did not confirm, so the person revokes there too. */
export async function disconnectOfficialMcp(
  teamId: string,
  provider: string,
): Promise<{ revoked: boolean }> {
  const id = known(provider)
  const result = await call<{ revoked?: unknown }>('DELETE', path(teamId, id), undefined, {
    retry: false,
    noRedirect: true,
  })

  forget(id)

  return { revoked: result.revoked === true }
}

const accountPath = (teamId: string, provider: string, connection: string) =>
  `${path(teamId, known(provider))}/connections/${accountId(connection)}`

const options = { retry: false, noRedirect: true } as const

/** Disconnects one account; the person's other accounts of the provider stay. */
export async function disconnectOfficialMcpAccount(
  teamId: string,
  provider: string,
  connection: string,
): Promise<{ revoked: boolean }> {
  const result = await call<{ revoked?: unknown }>(
    'DELETE',
    accountPath(teamId, provider, connection),
    undefined,
    options,
  )

  return { revoked: result.revoked === true }
}

function accountView(value: unknown) {
  const connection = parseOfficialMcpConnection(value)

  if (!connection) throw new Error('The server returned an account the app does not read.')

  return connection
}

/** Renames one account; null gives it back the service's name, numbered when taken. */
export async function renameOfficialMcpAccount(
  teamId: string,
  provider: string,
  connection: string,
  name: string | null,
) {
  return accountView(
    await call('PATCH', accountPath(teamId, provider, connection), { name }, options),
  )
}

/** Whether the Bots made later get this account. */
export async function setOfficialMcpNewBots(
  teamId: string,
  provider: string,
  connection: string,
  allowed: boolean,
) {
  return accountView(
    await call(
      'PUT',
      `${accountPath(teamId, provider, connection)}/new-bots`,
      newBotsBody(allowed),
      options,
    ),
  )
}

/** Allows or stops one Bot on one account, and only that Bot. */
export async function setOfficialMcpAccountBot(
  teamId: string,
  provider: string,
  connection: string,
  botId: string,
  allowed: boolean,
) {
  if (typeof botId !== 'string' || botId.length === 0 || botId.length > 128) {
    throw new Error('Unknown Bot.')
  }

  return accountView(
    await call(
      allowed ? 'PUT' : 'DELETE',
      `${accountPath(teamId, provider, connection)}/bots/${encodeURIComponent(botId)}`,
      undefined,
      options,
    ),
  )
}

/** Saves a reviewed change to one named account. */
export async function saveOfficialMcpAccessReview(
  teamId: string,
  provider: string,
  connection: string,
  review: OfficialMcpAccessReview,
) {
  return accountView(
    await call('PUT', `${accountPath(teamId, provider, connection)}/bots`, review, options),
  )
}
