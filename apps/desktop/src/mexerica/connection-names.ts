import { parseAtlasError } from '../api/errors.ts'

export type ConnectionNameTarget =
  | { kind: 'personal'; service: string }
  | { kind: 'team'; teamId: string; service: string; space: 'team' | 'mine' }
  | { kind: 'mcp'; teamId: string }

export type NamedConnection = {
  id: string
  displayName: string
  name: string | null
  number: number | null
  revision: number
  editable: boolean
}

export type ConnectionRenameChange = { id: string; name: string | null; revision: number }

const SLUG = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/u

const DATABASE_SERVICES = [
  'database-mongodb',
  'database-postgresql',
  'database-mysql',
  'database-cloudflare-d1',
]

/** The server connection types behind one Desktop connector. Unknown slugs list nothing. */
export function connectionNameServices(provider: string): string[] {
  if (provider === 'mongodb') return DATABASE_SERVICES
  if (provider === 'onprem-k8s') return ['onprem']

  return SLUG.test(provider) ? [provider] : []
}

export function connectionNamePath(target: ConnectionNameTarget): string {
  if (target.kind === 'mcp') {
    return `/teams/${encodeURIComponent(target.teamId)}/mcp-connection-names`
  }
  if (!SLUG.test(target.service)) throw new Error('Invalid connection type')
  if (target.kind === 'personal') {
    return `/personal-credentials/connection-names/${target.service}`
  }
  const space = target.space === 'mine' ? '?space=mine' : ''

  return `/teams/${encodeURIComponent(target.teamId)}/connection-names/${target.service}${space}`
}

/**
 * A server without the names API (older, self-hosted, flag off) or a member who may not read
 * it answers with one of these; the Desktop then keeps the label it always showed.
 */
export function connectionNamesUnavailable(error: unknown): boolean {
  const { code } = parseAtlasError(error)

  return (
    code === 'connection_names_disabled' ||
    code === 'route_not_found' ||
    code === 'not_found' ||
    code === 'forbidden'
  )
}

function namedConnection(value: unknown): NamedConnection | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const number = row.number
  const revision = row.revision

  if (
    typeof row.id !== 'string' ||
    typeof row.displayName !== 'string' ||
    row.displayName.length === 0 ||
    !(row.name === null || typeof row.name === 'string') ||
    !(
      number === null ||
      (typeof number === 'number' && Number.isSafeInteger(number) && number > 0)
    ) ||
    typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    typeof row.editable !== 'boolean'
  ) {
    return null
  }

  return {
    id: row.id,
    displayName: row.displayName,
    name: row.name,
    number,
    revision,
    editable: row.editable,
  }
}

/** Reads version 1 of the names API. Any other shape means "no names": the old label stays. */
export function parseConnectionNames(value: unknown): NamedConnection[] | null {
  if (!value || typeof value !== 'object') return null
  const body = value as Record<string, unknown>

  if (body.version !== 1 || !Array.isArray(body.connections)) return null

  return body.connections.flatMap((row) => {
    const parsed = namedConnection(row)

    return parsed ? [parsed] : []
  })
}

const RENAME_ERRORS = {
  connection_name_unavailable: 'unavailable',
  invalid_connection_name: 'invalid',
  connection_name_changed: 'stale',
  connection_identity_changed: 'stale',
  connection_names_changed: 'stale',
} as const

export type ConnectionRenameError = (typeof RENAME_ERRORS)[keyof typeof RENAME_ERRORS]

export function connectionRenameError(error: unknown): ConnectionRenameError | undefined {
  const { code } = parseAtlasError(error)

  return code && Object.hasOwn(RENAME_ERRORS, code)
    ? RENAME_ERRORS[code as keyof typeof RENAME_ERRORS]
    : undefined
}

/** The label to show: the connection name, then the original label when they differ. */
export function namedLabel(label: string, connection: { displayName: string } | undefined): string {
  if (!connection || connection.displayName === label) return label

  return `${connection.displayName} · ${label}`
}

/** Bindings behind each screen id, for pages that group several bindings in one entry. */
export function groupBindings(pairs: readonly { screen: string; binding: string }[]) {
  const grouped = new Map<string, string[]>()

  for (const { screen, binding } of pairs) {
    grouped.set(screen, [...(grouped.get(screen) ?? []), binding])
  }

  return grouped
}
