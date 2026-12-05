import { publicProtocol } from '../../../backend/src/mexerica/app-link.ts'
import {
  catalogUnavailable,
  catalogProject,
  catalogStartRoute,
  isComposioConnectLink,
  parseCatalogCapabilities,
  parseCatalogConnection,
  parseCatalogConnections,
  parseCatalogPage,
} from '../../src/mexerica/composio/contract.ts'
import { parseAtlasError } from '../../src/api/errors.ts'
import { signedIn } from '../account-request.ts'
import { call } from '../atlas/client.ts'

import type { SignedIn } from '../account-request.ts'
import type {
  CatalogConnection,
  CatalogConnectionResult,
  CatalogProject,
  CatalogWaitingChoice,
} from '../../src/mexerica/composio/contract.ts'

const HOST = 'composio-connection'
const PENDING_MS = 10 * 60 * 1000

// The browser comes back with only state and a one-time code; the account and team that started
// the flow stay here (a flow dies when the account changes), and the code never leaves main.
// A flow is finished once: a return that arrives while it is being finished is ignored, and after
// "another account was connected" only the member's "keep as new" choice may use the code.
const pending = new Map<
  string,
  {
    account: SignedIn
    teamId: string
    toolkit: string
    reconnect?: string
    expiresAt: number
    code?: string
    busy?: boolean
    mismatch?: boolean
  }
>()

const teamPath = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/composio-connections`

function prune() {
  const now = Date.now()

  for (const [state, entry] of pending) {
    if (entry.expiresAt <= now || entry.account.signal.aborted) pending.delete(state)
  }
}

async function unlessUnavailable<T>(read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read()
  } catch (err) {
    if (catalogUnavailable(err)) return fallback
    throw err
  }
}

export function readCatalogCapabilities(account?: SignedIn) {
  return unlessUnavailable(
    async () =>
      parseCatalogCapabilities(
        await call('GET', '/composio-catalog/capabilities', undefined, {
          account,
          noRedirect: true,
        }),
      ),
    { catalog: false, connections: false },
  )
}

export function listCatalogServices(query: { q?: string; cursor?: string }) {
  const params = new URLSearchParams()

  if (query.q?.trim()) params.set('q', query.q.trim().slice(0, 120))
  if (query.cursor) params.set('cursor', query.cursor)
  const search = params.size ? `?${params.toString()}` : ''

  return unlessUnavailable(
    async () => parseCatalogPage(await call('GET', `/composio-catalog/services${search}`)),
    { items: [], nextCursor: null },
  )
}

export function listCatalogConnections(teamId: string) {
  return unlessUnavailable(
    async () => parseCatalogConnections(await call('GET', teamPath(teamId))),
    null,
  )
}

async function begin(teamId: string, toolkit: string, reconnect?: string) {
  const account = await signedIn()
  const route =
    catalogStartRoute(toolkit) === 'start'
      ? 'start'
      : catalogStartRoute(toolkit, await readCatalogCapabilities(account), reconnect)

  if (!route) throw new Error('This service is not prepared on the server.')
  const started = await call<{ state?: unknown; authorizeUrl?: unknown }>(
    'POST',
    `${teamPath(teamId)}/${route}`,
    reconnect ? { toolkit, reconnect } : { toolkit },
    { retry: false, account, noRedirect: true },
  )

  if (
    typeof started.state !== 'string' ||
    typeof started.authorizeUrl !== 'string' ||
    !isComposioConnectLink(started.authorizeUrl)
  ) {
    throw new Error('The server returned a connection link the app does not open.')
  }
  prune()
  pending.set(started.state, {
    account,
    teamId,
    toolkit,
    ...(reconnect ? { reconnect } : {}),
    expiresAt: Date.now() + PENDING_MS,
  })

  return { state: started.state, url: started.authorizeUrl }
}

/** Starts a flow and returns the checked Composio link for the browser. */
export async function startCatalogConnection(
  teamId: string,
  toolkit: string,
  reconnect?: string,
): Promise<string> {
  return (await begin(teamId, toolkit, reconnect)).url
}

/**
 * Starts a flow and runs it in a window over the app, which `open` closes on this flow's own return
 * link (its state); the flow then finishes here, as from the browser. Closing the window first, or a
 * window that fails, ends the flow.
 */
export async function connectCatalogInWindow(
  teamId: string,
  toolkit: string,
  open: (url: string, isReturn: (url: string) => boolean) => Promise<string | null>,
): Promise<CatalogConnectionResult> {
  const { state, url } = await begin(teamId, toolkit)
  const isReturn = (next: string) => parse(next)?.searchParams.get('state') === state
  let returned: string | null = null

  try {
    returned = await open(url, isReturn)
  } finally {
    if (!returned || !isReturn(returned)) pending.delete(state)
  }
  const own = returned !== null && isReturn(returned) ? returned : null
  const result = own ? await completeCatalogConnectionUrl(own) : null

  return result ?? { state, teamId, error: own ? 'complete_failed' : 'access_denied' }
}

export async function bindCatalogProject(
  teamId: string,
  id: string,
  input: CatalogProject,
): Promise<void> {
  const project = catalogProject(input)
  const account = await signedIn()
  const capabilities = await readCatalogCapabilities(account)

  if (
    !project ||
    !capabilities.projectConnectors ||
    (project.toolkit === 'posthog' && !capabilities.personalKeys?.includes('posthog'))
  ) {
    throw new Error('This project connection is not prepared on the server.')
  }

  await call('POST', `${teamPath(teamId)}/${encodeURIComponent(id)}/project`, project, {
    retry: false,
    noRedirect: true,
    account,
  })
}

export const catalogProjectChannels = {
  'atlas:bindCatalogProject': (_event: unknown, ...input: Parameters<typeof bindCatalogProject>) =>
    bindCatalogProject(...input),
}

export function removeCatalogConnection(teamId: string, id: string): Promise<void> {
  return call('DELETE', `${teamPath(teamId)}/${encodeURIComponent(id)}`, undefined, {
    retry: false,
    noRedirect: true,
  })
}

function parse(rawUrl: string): URL | null {
  const url = URL.parse(rawUrl)

  return url?.protocol === publicProtocol && url.hostname === HOST ? url : null
}

export function isCatalogConnectionUrl(rawUrl: string): boolean {
  return parse(rawUrl) !== null
}

async function complete(state: string, asNew: boolean): Promise<CatalogConnectionResult | null> {
  const entry = pending.get(state)

  if (!entry?.code || entry.expiresAt <= Date.now()) {
    pending.delete(state)

    return { state, error: 'composio_connection_not_found' }
  }
  if (entry.busy || asNew !== Boolean(entry.mismatch)) return null
  const { teamId } = entry

  entry.busy = true
  try {
    const connection: CatalogConnection | null = parseCatalogConnection(
      await call(
        'POST',
        `${teamPath(teamId)}/complete`,
        asNew ? { state, code: entry.code, asNew: true } : { state, code: entry.code },
        { retry: false, account: entry.account, noRedirect: true },
      ),
    )

    pending.delete(state)

    return connection ? { state, teamId, connection } : { state, teamId, error: 'complete_failed' }
  } catch (err) {
    const code = parseAtlasError(err).code ?? 'complete_failed'

    if (code === 'composio_identity_mismatch' && !asNew) {
      entry.busy = false
      entry.mismatch = true
    } else {
      pending.delete(state)
    }

    return { state, teamId, error: code }
  }
}

/** Finishes the flow the browser returned from. Unknown or expired states do nothing. */
export async function completeCatalogConnectionUrl(
  rawUrl: string,
): Promise<CatalogConnectionResult | null> {
  const params = parse(rawUrl)?.searchParams

  if (!params) return null
  prune()
  const state = params.get('state')
  const error = params.get('error')
  const code = params.get('code')
  const entry = state ? pending.get(state) : undefined

  if (!state || !entry) return { state: null, error: error ?? 'composio_connection_not_found' }
  if (entry.busy || entry.mismatch) return null
  if (error || !code) {
    pending.delete(state)

    return { state, teamId: entry.teamId, error: error ?? 'missing_code' }
  }
  entry.code = code

  return complete(state, false)
}

/** After "another account was connected", the member chose to keep it as a new connection. */
export async function completeCatalogConnectionAsNew(
  state: string,
): Promise<CatalogConnectionResult> {
  return (await complete(state, true)) ?? { state, error: 'composio_connection_in_progress' }
}

/**
 * Flows of one team waiting for the member's "keep as new" choice, for any window to ask.
 * The code stays here; only the state and what was being reconnected leave.
 */
export function waitingCatalogConnections(teamId: string): CatalogWaitingChoice[] {
  prune()

  return [...pending].flatMap(([state, entry]) =>
    entry.teamId === teamId && entry.mismatch && !entry.busy
      ? [
          {
            state,
            toolkit: entry.toolkit,
            ...(entry.reconnect ? { reconnect: entry.reconnect } : {}),
          },
        ]
      : [],
  )
}

/** The member gave up on a pending flow: forget its code. */
export function forgetCatalogConnection(state: string): void {
  pending.delete(state)
}
