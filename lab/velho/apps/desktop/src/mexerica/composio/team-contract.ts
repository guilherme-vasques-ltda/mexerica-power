import { parseAtlasError } from '../../api/errors.ts'
import { pluginsBrandText } from '../brand.ts'

import { catalogUnavailable, parseCatalogConnection } from './contract.ts'

import type { CatalogCapabilities, CatalogConnection } from './contract.ts'

/**
 * A team connection (MEP-96). An administrator also reads who may use it, the list's revision
 * to save it against, and whether it stopped because whoever connected it left the team.
 * `viewerIsOwner` and `fromShare` come from a newer server; an older one sends neither and both
 * read false.
 */
export type TeamConnection = CatalogConnection & {
  stopped: boolean
  viewerIsOwner: boolean
  fromShare: boolean
  admin?: { memberAllowList: string[]; listRevision: number; authorizedBy: string | null }
}

/** A member's own connection offered to the team, with the name and number it will take there. */
export type ShareRequest = {
  connectionId: string
  requestedBy: string
  createdAt: string
  toolkit: string
  serviceName: string
  identity: string | null
  preview: {
    name: string | null
    number: number
    displayName: string
    nameAvailable: boolean
    revision: number
  }
}

/** What the server announced: nothing new is shown or called on a server without it (MEP-52). */
export const teamScreens = (caps: CatalogCapabilities | undefined) => ({
  team: caps?.connections === true && caps.teamConnections === true,
  shares:
    caps?.connections === true && caps.teamConnections === true && caps.shareRequests === true,
})

/**
 * "Make private": on a server that announces ownership, only for the member whose own connection
 * was shared; on an older one, for anyone who sees the row, and the server refuses whoever may not.
 */
export function canMakePrivate(connection: TeamConnection, caps: CatalogCapabilities | undefined) {
  if (!teamScreens(caps).shares || connection.stopped) return false

  return caps?.teamOwnership !== true || (connection.viewerIsOwner && connection.fromShare)
}

/** The connection a Reconnect replaces: the same one on a server that reconnects in place, else a new one. */
export const reconnectTarget = (
  connection: TeamConnection,
  caps: CatalogCapabilities | undefined,
): string | undefined => (caps?.teamReconnect === true ? connection.id : undefined)

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

function teamConnection(value: unknown): TeamConnection | null {
  const row = record(value)
  const base = parseCatalogConnection(value)

  if (!row || !base) return null
  const flags = {
    stopped: typeof row.orphanedAt === 'string',
    viewerIsOwner: row.viewerIsOwner === true,
    fromShare: row.fromShare === true,
  }
  const list = row.memberAllowList

  if (!Array.isArray(list) || !count(row.listRevision)) return { ...base, ...flags }

  return {
    ...base,
    ...flags,
    admin: {
      memberAllowList: list.filter((id): id is string => typeof id === 'string'),
      listRevision: row.listRevision,
      authorizedBy: typeof row.authorizedBy === 'string' ? row.authorizedBy : null,
    },
  }
}

/** Version 1 of the team list; any other version reads as "none". */
export function parseTeamConnections(value: unknown): TeamConnection[] | null {
  const body = record(value)

  if (body?.version !== 1 || !Array.isArray(body.connections)) return null

  return body.connections.flatMap((row) => {
    const parsed = teamConnection(row)

    return parsed ? [parsed] : []
  })
}

export function parseTeamConnection(value: unknown): TeamConnection | null {
  return teamConnection(value)
}

function shareRequest(value: unknown): ShareRequest | null {
  const row = record(value)
  const preview = record(row?.preview)

  if (
    !row ||
    !preview ||
    typeof row.connectionId !== 'string' ||
    typeof row.requestedBy !== 'string' ||
    typeof row.createdAt !== 'string' ||
    typeof row.toolkit !== 'string' ||
    typeof row.serviceName !== 'string' ||
    !(row.identity === null || row.identity === undefined || typeof row.identity === 'string') ||
    !(preview.name === null || typeof preview.name === 'string') ||
    !count(preview.number) ||
    typeof preview.displayName !== 'string' ||
    typeof preview.nameAvailable !== 'boolean' ||
    !count(preview.revision)
  ) {
    return null
  }

  return {
    connectionId: row.connectionId,
    requestedBy: row.requestedBy,
    createdAt: row.createdAt,
    toolkit: row.toolkit,
    serviceName: pluginsBrandText(row.serviceName),
    identity: typeof row.identity === 'string' ? row.identity : null,
    preview: {
      name: preview.name,
      number: preview.number,
      displayName:
        preview.name === null ? pluginsBrandText(preview.displayName) : preview.displayName,
      nameAvailable: preview.nameAvailable,
      revision: preview.revision,
    },
  }
}

/** Version 1 of the pending requests; any other version reads as "none". */
export function parseShareRequests(value: unknown): ShareRequest[] | null {
  const body = record(value)

  if (body?.version !== 1 || !Array.isArray(body.requests)) return null

  return body.requests.flatMap((row) => {
    const parsed = shareRequest(row)

    return parsed ? [parsed] : []
  })
}

/** A server or a team without team connections, or share requests, answers with one of these. */
export function teamUnavailable(error: unknown): boolean {
  const { code } = parseAtlasError(error)

  return (
    catalogUnavailable(error) ||
    code === 'composio_team_connections_disabled' ||
    code === 'composio_share_requests_disabled'
  )
}

const TEAM_ERRORS = {
  composio_team_list_changed: 'list_changed',
  composio_team_member_unknown: 'member_unknown',
  connection_names_changed: 'changed',
  connection_name_unavailable: 'name_unavailable',
  composio_connection_limit: 'limit',
  forbidden: 'forbidden',
  connection_not_found: 'gone',
  composio_connection_not_found: 'gone',
  composio_team_connections_disabled: 'unavailable',
  composio_share_requests_disabled: 'unavailable',
} as const

export type TeamConnectionError = (typeof TEAM_ERRORS)[keyof typeof TEAM_ERRORS] | 'failed'

export function teamConnectionError(error: unknown): TeamConnectionError {
  const { code } = parseAtlasError(error)

  return code && Object.hasOwn(TEAM_ERRORS, code)
    ? TEAM_ERRORS[code as keyof typeof TEAM_ERRORS]
    : 'failed'
}
