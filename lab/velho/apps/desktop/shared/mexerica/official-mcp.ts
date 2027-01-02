import { OFFICIAL_MCP_IDS } from './official-mcp-catalog.ts'

import type { OfficialMcpId } from './official-mcp-catalog.ts'

export * from './official-mcp-catalog.ts'

/** One account of the person. `id` and `name` come only from a server with several accounts. */
export type OfficialMcpConnection = {
  id?: string
  name?: string
  provider: OfficialMcpId
  status: 'active' | 'reconnect' | 'closing'
  scopes: string[]
  botIds: string[]
  /** Whether Bots made later get in; absent on a server that does not keep it. */
  newBots?: boolean
  createdAt: string
  updatedAt: string
}

export type OfficialMcpAccessReview = { reviewedAt: string; before: string[]; after: string[] }

export type OfficialMcpProvider = {
  botAccessReview?: true
  redirectUri?: string
  privateMedia?: true
  /** The server takes which Bots use a new account with the sign-in. */
  botAccess?: true
  id: OfficialMcpId
  name: string
  available: boolean
  broadOnly: boolean
  /** The oldest account; the only one a server from before several accounts knows. */
  connection?: OfficialMcpConnection
  /** Every account, oldest first; present only when the server keeps several per provider. */
  connections?: OfficialMcpConnection[]
}

/** What the browser's return finished: the connection, or why it did not. */
export type OfficialMcpReturn =
  | { teamId: string; provider: OfficialMcpId; connection: OfficialMcpConnection }
  | { teamId?: string; provider?: OfficialMcpId; error: string }

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const strings = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : null

export const isOfficialMcpId = (value: unknown): value is OfficialMcpId =>
  typeof value === 'string' && (OFFICIAL_MCP_IDS as readonly string[]).includes(value)

export function parseOfficialMcpConnection(value: unknown): OfficialMcpConnection | null {
  const row = record(value)
  const scopes = strings(row?.scopes)
  const botIds = strings(row?.botIds)

  if (
    !row ||
    !isOfficialMcpId(row.provider) ||
    (row.status !== 'active' && row.status !== 'reconnect' && row.status !== 'closing') ||
    !scopes ||
    !botIds ||
    typeof row.createdAt !== 'string' ||
    typeof row.updatedAt !== 'string'
  ) {
    return null
  }

  const id = typeof row.id === 'string' && /^[a-f0-9]{24}$/u.test(row.id) ? row.id : undefined
  const name = typeof row.name === 'string' && row.name.trim() !== '' ? row.name : undefined

  return {
    ...(id && name ? { id, name } : {}),
    provider: row.provider,
    status: row.status,
    scopes,
    botIds,
    ...(typeof row.newBots === 'boolean' ? { newBots: row.newBots } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

/**
 * The list the server sent, in the app's order; a provider this app does not know is left out,
 * and a reply in another shape counts as no list at all.
 */
export function parseOfficialMcpList(value: unknown): OfficialMcpProvider[] | null {
  const body = record(value)

  if (body?.version !== 1 || !Array.isArray(body.providers)) return null
  const providers = body.providers.flatMap((item): OfficialMcpProvider[] => {
    const row = record(item)

    if (
      !row ||
      !isOfficialMcpId(row.id) ||
      typeof row.name !== 'string' ||
      typeof row.available !== 'boolean' ||
      typeof row.broadOnly !== 'boolean'
    ) {
      return []
    }
    const connection = parseOfficialMcpConnection(row.connection)
    const connections = Array.isArray(row.connections)
      ? row.connections.flatMap((item) => {
          const account = parseOfficialMcpConnection(item)

          return account?.id && account.provider === row.id && account.status !== 'closing'
            ? [account]
            : []
        })
      : undefined

    if (row.id === 'keepa' && !row.available && !connections?.length && !connection) return []

    return [
      {
        id: row.id,
        name: row.name,
        available: row.available,
        ...(row.id === 'titanos' && row.privateMedia === true && row.available
          ? { privateMedia: true as const }
          : {}),
        ...(row.botAccess === true ? { botAccess: true as const } : {}),
        ...(row.botAccessReview === true ? { botAccessReview: true as const } : {}),
        broadOnly: row.broadOnly,
        ...(connections
          ? { connections, ...(connections[0] ? { connection: connections[0] } : {}) }
          : connection && connection.status !== 'closing'
            ? { connection }
            : {}),
      },
    ]
  })

  return OFFICIAL_MCP_IDS.flatMap((id) => providers.find((provider) => provider.id === id) ?? [])
}

const ROUTE_NOT_FOUND = /^Route [A-Z]+ \S* not found$/

/** A server from before these connectors answers 404: the cards stay hidden. */
export function officialMcpMissing(error: { code?: string; message: string }): boolean {
  if (error.code === 'route_not_found') return true

  return error.code === 'not_found' && ROUTE_NOT_FOUND.test(error.message)
}

/** The proof of this app instance for one sign-in: 32 random bytes, base64url. */
export function newInitiator(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))

  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
}

/** The host each provider's sign-in page is on, as the server pins it. */
const AUTHORIZE_HOST: Record<Exclude<OfficialMcpId, 'keepa'>, string> = {
  titanos: 'www.titanos.com.br',
  otto: 'otto.doti.gg',
  visor: 'dashboard.visorfinance.app',
  higgsfield: 'higgsfield.ai',
  helium10: 'members.helium10.com',
  junglescout: 'ai.junglescout.com',
  conty: 'mcp.appconty.com',
  himetrica: 'app.himetrica.com',
  dinzo: 'api.dinzo.com.br',
  confluence: 'auth.atlassian.com',
  rankagents: 'rankagents.app',
  bling: 'mcp.bling.com.br',
  monid: 'clerk.app.monid.ai',
  clerk: 'clerk.clerk.com',
  neon: 'mcp.neon.tech',
  trello: 'auth.atlassian.com',
  treg: 'treg.to',
  basecamp: 'app.basecamp.com',
  bitbucket: 'auth.atlassian.com',
  mailchimp: 'oauth.mailchimp.com',
  monday: 'auth.monday.com',
  granola: 'mcp-auth.granola.ai',
  cal: 'mcp.cal.com',
  tally: 'api.tally.so',
  beehiiv: 'mcp.beehiiv.com',
  googlesheets: 'accounts.google.com',
}

/** The page a sign-in opens: https on the provider's own host only. */
export function isAuthorizeUrl(id: OfficialMcpId, value: unknown): value is string {
  if (id === 'keepa') return false
  const url = typeof value === 'string' ? URL.parse(value) : null

  return (
    url?.protocol === 'https:' &&
    url.hostname === AUTHORIZE_HOST[id] &&
    url.port === '' &&
    url.username === '' &&
    url.password === ''
  )
}

export type PrivateMedia = {
  teamId: string
  connection: string
  botId: string
  selection: string
  step: string
  bytes: Uint8Array
}
export type MediaResult =
  | { status: 'completed'; assetId: string }
  | { status: 'awaiting_confirmation' | 'processing'; uploadId: string }

const mediaId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu

export function mediaRoute(input: PrivateMedia) {
  const { teamId, connection, botId, selection, step, bytes } = input

  if (
    !/^[a-z0-9_-]{1,128}$/iu.test(teamId) ||
    !/^[a-f0-9]{24}$/u.test(connection) ||
    !/^[a-z0-9_-]{1,128}$/iu.test(botId) ||
    !mediaId.test(selection) ||
    (step !== 'prepare' && !mediaId.test(step)) ||
    !(bytes instanceof Uint8Array) ||
    !bytes.length ||
    bytes.length > 5 * 1024 * 1024
  )
    throw new Error('Invalid selection')

  return `/teams/${teamId}/official-mcp/titanos/connections/${connection}/bots/${botId}/media/${selection}/${step}`
}

export function mediaResult(value: unknown, step: string): MediaResult {
  const row = record(value)

  if (
    step !== 'prepare' &&
    row?.status === 'completed' &&
    typeof row.assetId === 'string' &&
    mediaId.test(row.assetId)
  )
    return { status: 'completed', assetId: row.assetId }
  if (
    (row?.status === 'awaiting_confirmation' || row?.status === 'processing') &&
    typeof row.uploadId === 'string' &&
    mediaId.test(row.uploadId) &&
    (step === 'prepare' ? row.status === 'awaiting_confirmation' : step === row.uploadId)
  )
    return { status: row.status, uploadId: row.uploadId }
  throw new Error('Invalid receipt')
}

export function mediaConfirmation(id: string) {
  if (!mediaId.test(id)) throw new Error('Invalid selection')

  return `https://${AUTHORIZE_HOST.titanos}/conta/mcp/autorizar?media_upload=${id}`
}
