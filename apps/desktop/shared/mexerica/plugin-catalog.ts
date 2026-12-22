// Read-only plugin catalog (MEP-1586). The server announces it; this decoder trusts nothing else.
export type CatalogPlugin = {
  id: string
  name: string
  description: string
  version: string
  origin: 'builtin' | 'installed' | 'remote'
  kind: string[]
  state: 'available' | 'unavailable' | 'error'
}

/** `available: false` means "use the behavior this app had before"; it never carries a reason. */
export type CatalogResult = { available: false } | { available: true; plugins: CatalogPlugin[] }

export const NO_CATALOG: CatalogResult = { available: false }

const SUPPORTED_PLATFORM = 1
const SUPPORTED_API = 1
const ORIGINS = new Set(['builtin', 'installed', 'remote'])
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

type ItemShape = 'malformed' | 'unknown' | 'known'

/** `malformed` takes the whole answer down; `unknown` is well formed but not something this app shows. */
function shapeOf(value: unknown): ItemShape {
  const raw = record(value)

  if (!raw) return 'malformed'
  if (!text(raw.id, 80) || !text(raw.name, 120) || !text(raw.version, 40)) return 'malformed'
  if (typeof raw.description !== 'string') return 'malformed'
  if (typeof raw.origin !== 'string' || typeof raw.state !== 'string') return 'malformed'
  if (!Array.isArray(raw.kind) || raw.kind.some((kind) => typeof kind !== 'string')) {
    return 'malformed'
  }

  return ORIGINS.has(raw.origin) && STATES.has(raw.state) ? 'known' : 'unknown'
}

/** Only for an item `shapeOf` called `known`. */
function toPlugin(value: unknown): CatalogPlugin {
  const raw = record(value) ?? {}

  return {
    id: text(raw.id, 80) ?? '',
    name: text(raw.name, 120) ?? '',
    description: String(raw.description).slice(0, 500),
    version: text(raw.version, 40) ?? '',
    origin: raw.origin as CatalogPlugin['origin'],
    kind: raw.kind as string[],
    state: raw.state as CatalogPlugin['state'],
  }
}

/**
 * The whole answer or nothing for a malformed item; an item with an origin or state this app does
 * not know is left out, so a newer server never takes the catalog down.
 */
export function decodeCatalog(value: unknown): CatalogPlugin[] | null {
  const raw = record(value)

  if (raw?.version !== SUPPORTED_PLATFORM || !Array.isArray(raw.plugins)) return null
  if (raw.plugins.length > MAX_PLUGINS) return null
  const shapes = raw.plugins.map(shapeOf)

  if (shapes.includes('malformed')) return null

  return raw.plugins.filter((_, index) => shapes[index] === 'known').map(toPlugin)
}
