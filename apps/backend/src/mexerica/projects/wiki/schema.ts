// A project's Wiki as a small book (MEP-2771): pages in a tree, Markdown blocks on a page, and
// every page and block naming where it comes from. A reader sees only what every source allows.
export const WIKI_LIMITS = {
  pages: 80,
  depth: 3,
  pageTitle: 80,
  pageAbout: 160,
  relations: 8,
  blocks: 400,
  heading: 120,
  reason: 200,
  text: 6_000,
  id: 64,
  perDay: 24,
  defaultPerDay: 6,
  /** What the updates of one day may spend; what is left waits for the next day. */
  dayTokens: 93_000,
  /** Failures in a row after which the first writing stops until someone asks again. */
  firstTries: 3,
  versions: 20,
  sourceChars: 30_000,
  /** What one update reads of the changes: their diffs, or half of that and the files again. */
  diffChars: 9_000,
  rereadChars: 6_000,
  promptChars: 4_000,
  pagePaths: 50,
  blockPaths: 8,
  updatePages: 8,
  itemPages: 3,
  createGroup: 3,
  looseItems: 10,
  recentChanges: 6,
} as const

export const WIKI_REASONS = ['code', 'work', 'decision', 'project', 'manual'] as const
export type WikiReason = (typeof WIKI_REASONS)[number]

export type WikiSource =
  | { kind: 'repo'; repo: string; paths: string[] }
  | { kind: 'project' }
  | { kind: 'note'; id: string }
  | { kind: 'deliverable'; id: string }
  | { kind: 'work'; sessionId: string }

export type WikiPage = {
  id: string
  parent?: string
  title: string
  about: string
  depends: string[]
  related: string[]
  sources: WikiSource[]
  changedAt: Date
}

/** `sources` is what the suggestion was written from, which may be more than the block's own. */
export type WikiOutdated = {
  at: Date
  sources: WikiSource[]
  reason?: string
  suggestion?: string
}

export type WikiBlock = {
  id: string
  page: string
  heading?: string
  text: string
  /** 'ai', or the person who wrote it; empty once that account is erased. */
  by: string
  sources: WikiSource[]
  outdated?: WikiOutdated
}

export type WikiBook = { pages: WikiPage[]; blocks: WikiBlock[] }

export type WikiChange = {
  id: string
  page: string
  kind: 'added' | 'changed' | 'removed'
  reason?: string
  /** What the reason was written from; it shows only to someone who sees all of it. */
  sources?: WikiSource[]
}

export type WikiAuto = {
  on: boolean
  userId: string
  runtimeId?: string
  model?: string
  /** Updates a day; null is no limit. */
  perDay: number | null
}

/** An affected page still to be reviewed, with the commit to compare from when code changed. */
export type WikiWaiting = { page: string; repo?: string; from?: string }

export type WikiWait = 'computer' | 'limit' | 'retry' | 'queue'
export type WikiPending = {
  since: Date
  last: Date
  reasons: WikiReason[]
  /** Nothing runs before this, and why. */
  until?: Date
  why?: WikiWait
}

export type WikiDoc = WikiBook & {
  _id: string
  teamId: string
  revision: number
  auto: WikiAuto
  /** The language the book is written in, from whoever turned it on first. */
  locale?: string
  /** The commit of each repository the book already covers, except for the pages in `waiting`. */
  heads: Record<string, string>
  headEtags?: Record<string, string>
  /** Notes, deliverables and Works changed up to here are in the book. */
  itemsAt?: Date
  /** The project's name and instructions the book was last checked against. */
  brief?: string
  toWrite?: string[]
  waiting?: WikiWaiting[]
  pending?: WikiPending
  /** The updates of the last day there was one, and what they spent. */
  runs?: { day: string; count: number; tokens?: number }
  /** Runs that failed in a row; each one makes the next wait longer. */
  failures?: number
  state: 'idle' | 'running' | 'failed'
  error?: string
  lease?: { id: string; until: Date }
  tokens?: number
  createdAt: Date
  updatedAt: Date
}

export type WikiVersionDoc = WikiBook & {
  _id: string
  teamId: string
  projectId: string
  revision: number
  author: string
  reasons: string[]
  changes: WikiChange[]
  undoOf?: number
  at: Date
}

/** A page still waiting for its title; what a request does not carry never names a page. */
export const UNTITLED = '…'

/** Notes, deliverables and Works, which can be forgotten or closed one by one. */
export const isItem = (source: WikiSource) => source.kind !== 'repo' && source.kind !== 'project'

/** The version that first wrote the book. */
export const CREATION = 'creation'

export const sourceKey = (source: WikiSource): string => {
  if (source.kind === 'project') return 'project'
  if (source.kind === 'repo') return `repo:${source.repo.toLowerCase()}`

  return `${source.kind}:${source.kind === 'work' ? source.sessionId : source.id}`
}

export const sourcesOf = (book: WikiBook): WikiSource[] => [
  ...book.pages.flatMap((page) => page.sources),
  ...book.blocks.flatMap((block) => [...block.sources, ...(block.outdated?.sources ?? [])]),
]

/** Each source once; a repository's paths are joined, up to `paths` of them. */
export function mergeSources(sources: readonly WikiSource[], paths: number): WikiSource[] {
  const merged = new Map<string, WikiSource>()

  for (const source of sources) {
    const key = sourceKey(source)
    const found = merged.get(key)

    if (source.kind !== 'repo') merged.set(key, { ...source })
    else
      merged.set(key, {
        ...source,
        paths: [
          ...new Set([...(found?.kind === 'repo' ? found.paths : []), ...source.paths]),
        ].slice(0, paths),
      })
  }

  return [...merged.values()]
}

/**
 * What a part of that page comes from: the files of its own page, and everything else its request
 * carried, because whoever reads the answer has to see all of it.
 */
export function partSources(page: readonly WikiSource[], carried: readonly WikiSource[]) {
  const own = new Set(page.map(sourceKey))
  const others = carried.flatMap((source): WikiSource[] => {
    if (source.kind !== 'repo') return [source]

    return own.has(sourceKey(source)) ? [] : [{ ...source, paths: [] }]
  })

  return mergeSources([...page, ...others], WIKI_LIMITS.blockPaths)
}

/** Whether a reader finds the same words by the same writer; a pending suggestion does not count. */
export const sameBlock = (a: WikiBlock, b: WikiBlock) =>
  a.page === b.page && (a.heading ?? '') === (b.heading ?? '') && a.text === b.text && a.by === b.by

export type WikiWhy = ReadonlyMap<string, { reason: string; sources: WikiSource[] }>

export function diffBlocks(
  before: readonly WikiBlock[],
  after: readonly WikiBlock[],
  why?: WikiWhy,
): WikiChange[] {
  const previous = new Map(before.map((block) => [block.id, block]))
  const next = new Set(after.map((block) => block.id))
  const change = (block: WikiBlock, kind: WikiChange['kind']): WikiChange => ({
    id: block.id,
    page: block.page,
    kind,
    ...why?.get(block.id),
  })

  return [
    ...after.flatMap((block) => {
      const old = previous.get(block.id)

      if (!old) return [change(block, 'added')]

      return sameBlock(old, block) ? [] : [change(block, 'changed')]
    }),
    ...before.filter((block) => !next.has(block.id)).map((block) => change(block, 'removed')),
  ]
}

/** A short id from a title that collides with none of `taken`. */
export function newId(seed: string, taken: ReadonlySet<string>): string {
  const base =
    seed
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/u)
      .filter(Boolean)
      .join('-')
      .slice(0, WIKI_LIMITS.id - 4)
      .replace(/-$/u, '') || 'page'
  let n = 1
  let id = base

  while (taken.has(id)) {
    n += 1
    id = `${base}-${String(n)}`
  }

  return id
}
