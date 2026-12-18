import { publicProtocol } from '../../../backend/src/mexerica/app-link.ts'
import { parseAtlasError } from '../../src/api/errors.ts'
import {
  isAuthorizeUrl,
  isOfficialMcpId,
  newInitiator,
  officialMcpMissing,
  parseOfficialMcpConnection,
  parseOfficialMcpList,
} from '../../src/mexerica/official-mcp/contract.ts'
import { signedIn } from '../account-request.ts'
import { call } from '../atlas/client.ts'

import type { SignedIn } from '../account-request.ts'
import type {
  OfficialMcpConnection,
  OfficialMcpId,
  OfficialMcpProvider,
  OfficialMcpReturn,
} from '../../src/mexerica/official-mcp/contract.ts'

const HOST = 'official-mcp-callback'
const PENDING_MS = 10 * 60 * 1000

/**
 * The sign-ins this app instance started, by provider. The initiator is drawn fresh for each one
 * and never leaves main except to the server, so only the instance that started a sign-in can
 * finish it; a newer start replaces the older one, as it does on the server.
 */
const pending = new Map<
  OfficialMcpId,
  { account: SignedIn; teamId: string; initiator: string; expiresAt: number; busy?: boolean }
>()

function path(teamId: string, provider?: OfficialMcpId) {
  const base = `/teams/${encodeURIComponent(teamId)}/official-mcp`

  return provider ? `${base}/${provider}` : base
}

function prune() {
  const now = Date.now()

  for (const [provider, entry] of pending) {
    if (entry.expiresAt <= now || entry.account.signal.aborted) pending.delete(provider)
  }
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
    if (officialMcpMissing(err)) return null
    throw err
  }
}

/** Starts a sign-in and returns the provider's page for the system browser. */
export async function startOfficialMcp(
  teamId: string,
  provider: string,
  acceptBroad?: boolean,
): Promise<string> {
  const id = known(provider)
  const account = await signedIn()
  const initiator = newInitiator()
  const started = await call<{ authorizeUrl?: unknown }>(
    'POST',
    `${path(teamId, id)}/start`,
    acceptBroad === true ? { initiator, acceptBroad: true } : { initiator },
    { retry: false, account, noRedirect: true },
  )

  if (!isAuthorizeUrl(started.authorizeUrl)) {
    throw new Error('The server returned a sign-in link the app does not open.')
  }
  prune()
  pending.set(id, { account, teamId, initiator, expiresAt: Date.now() + PENDING_MS })

  return started.authorizeUrl
}

function parse(rawUrl: string): URL | null {
  const url = URL.parse(rawUrl)

  return url?.protocol === publicProtocol && url.hostname === HOST ? url : null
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
    pending.delete(provider)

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
    return { teamId, provider, error: parseAtlasError(err).code ?? 'complete_failed' }
  } finally {
    pending.delete(provider)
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

  pending.delete(id)

  return { revoked: result.revoked === true }
}

/** The person's own Bots allowed to use the connection; the list replaces the one before. */
export async function setOfficialMcpBots(
  teamId: string,
  provider: string,
  botIds: string[],
): Promise<OfficialMcpConnection> {
  const connection = parseOfficialMcpConnection(
    await call(
      'PUT',
      `${path(teamId, known(provider))}/bots`,
      { botIds },
      {
        retry: false,
        noRedirect: true,
      },
    ),
  )

  if (!connection) throw new Error('The server returned a connection the app does not read.')

  return connection
}

export const officialMcpChannels = {
  'mexerica:officialMcpList': (_e: unknown, teamId: string) => listOfficialMcp(teamId),
  'mexerica:officialMcpDisconnect': (_e: unknown, teamId: string, provider: string) =>
    disconnectOfficialMcp(teamId, provider),
  'mexerica:officialMcpBots': (_e: unknown, teamId: string, provider: string, botIds: string[]) =>
    setOfficialMcpBots(teamId, provider, botIds),
}
