// Packs per Bot (MEP-1574, MEP-1597). Pure rules: which already-authorized servers, connections
// and team skills a Bot shows always, lists in a short catalog, or hides. Nothing here grants access: it only
// narrows what the Bot is already allowed to use.
export const PACK_STATES = ['always', 'catalog', 'off'] as const

export type PackState = (typeof PACK_STATES)[number]

/** A team MCP server, a Mexerica Plugins connection, an official connector account, a team skill. */
export const PACK_KINDS = ['mcp', 'plugin', 'connector', 'skill'] as const

export type PackKind = (typeof PACK_KINDS)[number]

/** `name` is what the model reads and asks for; `title`, when set, is what the owner reads instead. */
export type PackItem = {
  id: string
  kind: PackKind
  name: string
  description: string
  title?: string
}

/** Only `catalog` and `off` are stored: a pack with no entry is `always`, as before this feature. */
export type PackStates = Record<string, 'catalog' | 'off'>

/**
 * One pack in one session. `since` and `dropped` are turn orders the server gave: the latest turn
 * already begun when the pack was loaded or dropped. `rev` grows with every load and drop, so a
 * write decided on an older reading is refused.
 */
export type LoadedPack = { id: string; rev: number; since: number; dropped?: number }

/** What one session holds: its packs and the order the server gave each turn, 0 for a turn it does not know. */
export type SessionPacks = { packs: LoadedPack[]; order: (turn: string | undefined) => number }

export const NO_SESSION_PACKS: SessionPacks = { packs: [], order: () => 0 }

export const MAX_STATES = 500
export const CATALOG_MAX_ITEMS = 40
export const CATALOG_MAX_BYTES = 4096
export const MAX_LOADED = 100
const LINE_DESCRIPTION = 120
const ID = /^(?:(?:mcp|plugin|connector):[a-f0-9]{24}|skill:[a-zA-Z0-9][a-zA-Z0-9._-]{0,127})$/u
const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu

const byCodeUnit = (a: string, b: string) => (a < b ? -1 : Number(a > b))

export const packId = (kind: PackKind, key: string) => `${kind}:${key}`

export const isPackId = (id: string) => ID.test(id)

export const kindOf = (id: string) => id.slice(0, id.indexOf(':')) as PackKind

/** The kinds with a saved choice: the only ones a turn has to look up. */
export const chosenKinds = (states: PackStates): ReadonlySet<PackKind> =>
  new Set(Object.keys(states).map(kindOf))

/** The saved states from a request body: ids that look like packs, `always` left out. Null when malformed. */
export function parsePackStates(value: unknown): PackStates | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const entries = Object.entries(value)

  if (entries.length > MAX_STATES) return null
  const states: PackStates = Object.create(null) as PackStates

  for (const [id, state] of entries) {
    if (!isPackId(id) || !PACK_STATES.includes(state as PackState)) return null
    if (state !== 'always') states[id] = state as 'catalog' | 'off'
  }

  return states
}

export const stateOf = (states: PackStates, id: string): PackState => states[id] ?? 'always'

/**
 * A load counts only for a turn that began after it, so an older turn still running never gets it.
 * A drop refuses calls at once; the offer of a turn already begun keeps showing the pack.
 */
const live = (entry: LoadedPack, order: number, at: 'offer' | 'call') =>
  entry.since < order && (entry.dropped === undefined || (at === 'offer' && entry.dropped >= order))

/** What one turn sees (`offer`) or may reach now (`call`). `order` is the turn's; with 0 no load counts. */
export function resolvePacks(input: {
  items: readonly PackItem[]
  states: PackStates
  loaded: readonly LoadedPack[]
  order: number
  at: 'offer' | 'call'
}) {
  const { items, states, order, at } = input
  const loaded = new Set(
    input.loaded.filter((entry) => live(entry, order, at)).map((entry) => entry.id),
  )
  const visible = items.filter((item) => {
    const state = stateOf(states, item.id)

    return state === 'always' || (state === 'catalog' && loaded.has(item.id))
  })
  const shown = new Set(visible.map((item) => item.id))
  const hidden = items.filter((item) => !shown.has(item.id))
  const catalog = items.filter(
    (item) => stateOf(states, item.id) === 'catalog' && !loaded.has(item.id),
  )

  return { visible, hidden, catalog }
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
