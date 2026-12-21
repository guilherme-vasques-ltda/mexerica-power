// Read-only plugin catalog (MEP-1586). The server announces it; this decoder trusts nothing else.
export type CatalogPlugin = {
  id: string
  name: string
  description: string
  version: string
  origin: 'builtin' | 'official' | 'third-party'
  kind: string[]
  state: 'available' | 'unavailable' | 'error'
}

/** `available: false` means "use the behavior this app had before"; it never carries a reason. */
export type CatalogResult = { available: false } | { available: true; plugins: CatalogPlugin[] }

export const NO_CATALOG: CatalogResult = { available: false }

const SUPPORTED_PLATFORM = 1
const SUPPORTED_API = 1
const ORIGINS = new Set(['builtin', 'official', 'third-party'])
const STATES = new Set(['available', 'unavailable', 'error'])
const MAX_PLUGINS = 200

const base = (teamId: string) => `/mexerica-plugins/v1/${encodeURIComponent(teamId)}`

export const capabilitiesPath = (teamId: string) => `${base(teamId)}/capabilities`
export const catalogPath = (teamId: string) => `${base(teamId)}/catalog`

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const text = (value: unknown, max: number) =>
  typeof value === 'string' && value.length > 0 && value.length <= max ? value : null

/** True only when the server announces the exact platform and API version this app speaks. */
export function platformAnnounced(value: unknown): boolean {
  const platform = record(record(value)?.platform)

  return platform?.version === SUPPORTED_PLATFORM && platform.apiVersion === SUPPORTED_API
}

function decodePlugin(value: unknown): CatalogPlugin | null {
  const raw = record(value)

  if (!raw) return null
  const id = text(raw.id, 80)
  const name = text(raw.name, 120)
  const version = text(raw.version, 40)

  if (!id || !name || !version || typeof raw.description !== 'string') return null
  if (!ORIGINS.has(String(raw.origin)) || !STATES.has(String(raw.state))) return null
  if (!Array.isArray(raw.kind) || raw.kind.some((kind) => typeof kind !== 'string')) return null

  return {
    id,
    name,
    description: raw.description.slice(0, 500),
    version,
    origin: raw.origin as CatalogPlugin['origin'],
    kind: raw.kind as string[],
    state: raw.state as CatalogPlugin['state'],
  }
}

/** The whole answer or nothing: one malformed item makes the catalog unusable, not partial. */
export function decodeCatalog(value: unknown): CatalogPlugin[] | null {
  const raw = record(value)

  if (raw?.version !== SUPPORTED_PLATFORM || !Array.isArray(raw.plugins)) return null
  if (raw.plugins.length > MAX_PLUGINS) return null
  const plugins = raw.plugins.map(decodePlugin)

  return plugins.every((plugin): plugin is CatalogPlugin => plugin !== null) ? plugins : null
}
