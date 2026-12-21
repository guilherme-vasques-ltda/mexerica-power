// Packs per Bot (MEP-1574). Pure rules: which already-authorized connected servers
// a Bot shows always, lists in a short catalog, or hides. Nothing here grants access: it only
// narrows what the Bot is already allowed to use.
export const PACK_STATES = ['always', 'catalog', 'off'] as const

export type PackState = (typeof PACK_STATES)[number]

export type PackItem = { id: string; kind: 'mcp'; name: string; description: string }

/** Only `catalog` and `off` are stored: a pack with no entry is `always`, as before this feature. */
export type PackStates = Record<string, 'catalog' | 'off'>

/** A pack loaded in one session: `since` is the turn that loaded it, `dropTurn` the turn that asked to drop it. */
export type LoadedPack = { id: string; since: string; dropTurn?: string }

export const MAX_STATES = 500
export const CATALOG_MAX_ITEMS = 40
export const CATALOG_MAX_BYTES = 4096
export const MAX_LOADED = 100
const LINE_DESCRIPTION = 120
const ID = /^mcp:[a-f0-9]{24}$/u
const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu

const byCodeUnit = (a: string, b: string) => (a < b ? -1 : Number(a > b))

export const packId = (kind: PackItem['kind'], key: string) => `${kind}:${key}`

/** The saved states from a request body: ids that look like packs, `always` left out. Null when malformed. */
export function parsePackStates(value: unknown): PackStates | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const entries = Object.entries(value)

  if (entries.length > MAX_STATES) return null
  const states: PackStates = Object.create(null) as PackStates

  for (const [id, state] of entries) {
    if (!ID.test(id) || !PACK_STATES.includes(state as PackState)) return null
    if (state !== 'always') states[id] = state as 'catalog' | 'off'
  }

  return states
}

export const stateOf = (states: PackStates, id: string): PackState => states[id] ?? 'always'

/** A load counts only from a turn after the one that made it; with no turn on either side it never counts. */
const settled = (turn: string, entry: LoadedPack) =>
  turn !== '' && entry.since !== '' && entry.since !== turn
const dropped = (turn: string, entry: LoadedPack) =>
  entry.dropTurn !== undefined && (!turn || entry.dropTurn !== turn)

/**
 * What one turn sees. A load or a drop asked for during a turn takes effect from the next one, so
 * the prompt and the tool list stay the same for the whole turn.
 */
export function resolvePacks(input: {
  items: readonly PackItem[]
  states: PackStates
  loaded: readonly LoadedPack[]
  turn: string
}) {
  const { items, states, loaded, turn } = input
  const known = new Set(items.map((item) => item.id))
  const live = new Set(
    loaded
      .filter((entry) => known.has(entry.id) && !dropped(turn, entry) && settled(turn, entry))
      .map((entry) => entry.id),
  )
  const visible = items.filter((item) => {
    const state = stateOf(states, item.id)

    return state === 'always' || (state === 'catalog' && live.has(item.id))
  })
  const shown = new Set(visible.map((item) => item.id))
  const hidden = items.filter((item) => !shown.has(item.id))
  const catalog = items.filter(
    (item) => stateOf(states, item.id) === 'catalog' && !live.has(item.id),
  )
  const keep = loaded.filter(
    (entry) =>
      known.has(entry.id) && stateOf(states, entry.id) === 'catalog' && !dropped(turn, entry),
  )

  return { visible, hidden, catalog, keep, changed: keep.length !== loaded.length }
}

const sorted = (items: readonly PackItem[]) =>
  items.toSorted((a, b) => byCodeUnit(a.kind, b.kind) || byCodeUnit(a.name, b.name))

const line = (item: PackItem) =>
  `- ${item.kind}:${item.name}: ${Array.from(item.description.replace(CONTROL, ' ').trim())
    .slice(0, LINE_DESCRIPTION)
    .join('')}`

const HEADER = [
  '## Pack catalog',
  '',
  'These packs are available on request and are not loaded now. Call `use_pack` with a name to load one from your next message and `drop_pack` to unload it. Loading a pack gives no new access.',
]

/** The catalog entries the block has room for: the same ones it prints, and the only ones `use_pack` accepts. */
export function shownCatalog(catalog: readonly PackItem[]): { items: PackItem[]; lines: string[] } {
  const lines: string[] = []
  const items: PackItem[] = []
  let bytes = Buffer.byteLength(HEADER.join('\n')) + 1

  for (const item of sorted(catalog).slice(0, CATALOG_MAX_ITEMS)) {
    const next = line(item)

    if (bytes + Buffer.byteLength(next) + 1 > CATALOG_MAX_BYTES) break
    lines.push(next)
    items.push(item)
    bytes += Buffer.byteLength(next) + 1
  }

  return { items, lines }
}

/** The short catalog block for the system prompt; empty when nothing is listed. Sorted, so it only changes with the states. */
export function renderCatalog(catalog: readonly PackItem[]): string {
  if (catalog.length === 0) return ''
  const { items, lines } = shownCatalog(catalog)
  const out = [...HEADER, '', ...lines]

  if (items.length < catalog.length)
    out.push(`- (${String(catalog.length - items.length)} more not listed)`)

  return out.join('\n')
}

/** The pack a model-given name means: `kind:name` or a name that only one pack has. */
export function matchPack(
  items: readonly PackItem[],
  raw: string,
): { pack?: PackItem; ambiguous: boolean } {
  const key = raw.trim().toLowerCase()
  const exact = items.filter((item) => `${item.kind}:${item.name}`.toLowerCase() === key)
  const found = exact.length > 0 ? exact : items.filter((item) => item.name.toLowerCase() === key)

  return found.length > 1 ? { ambiguous: true } : { pack: found[0], ambiguous: false }
}
