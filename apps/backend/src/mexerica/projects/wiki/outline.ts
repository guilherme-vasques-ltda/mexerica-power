// Reads the outline the AI planned into pages of the book. What is wrong in an item is fixed or
// left out on its own: a bad path or relation never takes the page, or its children, with it.
import { cleanLine } from './ai-parse'
import { UNTITLED, WIKI_LIMITS, mergeSources, newId } from './schema'

import type { WikiPage, WikiSource } from './schema'

export type OutlineContext = {
  /** Repositories the request showed, each with its files. */
  repos: readonly { repo: string; files: readonly string[] }[]
  /** Notes, deliverables and Works the request showed, by the id it gave them. */
  items: ReadonlyMap<string, WikiSource>
  /** Every page needs this one: the closed repository the request is about. */
  must?: string
  /** Pages the request was told about, which a new page may sit inside or point to. */
  known: readonly WikiPage[]
  /** Every id already used in the book. */
  taken: ReadonlySet<string>
  room: number
  now: Date
}

type RawPage = Record<
  'id' | 'parent' | 'title' | 'about' | 'sources' | 'depends' | 'related',
  unknown
>

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap((row) => (typeof row === 'string' && row.trim() ? [row.trim()] : []))
    : []

function rawPages(reply: string): RawPage[] | null {
  try {
    const data = JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)) as {
      pages?: unknown
    }

    return Array.isArray(data.pages)
      ? data.pages.filter((row): row is RawPage => Boolean(row) && typeof row === 'object')
      : null
  } catch {
    return null
  }
}

function sourcesFrom(values: readonly string[], context: OutlineContext): WikiSource[] {
  const found = values.flatMap((value): WikiSource[] => {
    const item = context.items.get(value)

    if (item) return [item]
    if (value === 'project') return context.must ? [] : [{ kind: 'project' }]
    const named = context.repos.find(({ repo }) => value.startsWith(`${repo}:`))
    const path = (named ? value.slice(named.repo.length + 1) : value)
      .split('/')
      .filter((part) => part && part !== '.')
      .join('/')

    if (!path) return []

    return (named ? [named] : context.repos).flatMap(({ repo, files }) =>
      files.some((file) => file === path || file.startsWith(`${path}/`))
        ? [{ kind: 'repo' as const, repo, paths: [path] }]
        : [],
    )
  })
  const needed = context.must
    ? context.repos.find(({ repo }) => repo === context.must)
    : found.length
      ? undefined
      : context.repos[0]

  if (needed && !found.some((source) => source.kind === 'repo' && source.repo === needed.repo)) {
    const intro = needed.files.find((file) => /^readme/iu.test(file)) ?? needed.files[0]

    if (intro) found.push({ kind: 'repo', repo: needed.repo, paths: [intro] })
  }

  return mergeSources(found.length ? found : [{ kind: 'project' }], WIKI_LIMITS.pagePaths)
}

/** The pages an outline adds, in reading order, or null when the answer is not an outline. */
export async function readOutline(
  reply: string,
  context: OutlineContext,
): Promise<WikiPage[] | null> {
  const raws = rawPages(reply)

  if (!raws) return null
  const taken = new Set(context.taken)
  const ids = new Map(context.known.map((page) => [page.id, page.id]))
  const rows: { page: WikiPage; raw: RawPage }[] = []

  for (const raw of raws.slice(0, context.room)) {
    const title = await cleanLine(raw.title, WIKI_LIMITS.pageTitle)

    if (!title) continue
    const asked = typeof raw.id === 'string' ? raw.id.trim() : ''
    const sources = sourcesFrom(strings(raw.sources), context)
    // The request carried other items too: the page is named when it is written, from its own.
    const later = context.items.size > 0
    const id = newId(later ? 'page' : asked || title, taken)

    taken.add(id)
    if (asked) ids.set(asked, id)
    rows.push({
      raw,
      page: {
        id,
        title: later ? UNTITLED : title,
        about: later ? UNTITLED : ((await cleanLine(raw.about, WIKI_LIMITS.pageAbout)) ?? title),
        depends: [],
        related: [],
        sources,
        changedAt: context.now,
      },
    })
  }
  const pages = new Map(
    [...context.known, ...rows.map((row) => row.page)].map((page) => [page.id, page]),
  )

  for (const { page, raw } of rows) {
    const parent = typeof raw.parent === 'string' ? ids.get(raw.parent.trim()) : undefined

    if (!parent || ancestors(pages, parent).includes(page.id)) continue
    page.parent = parent
  }
  for (const { page } of rows) fitDepth(pages, page)
  for (const { page, raw } of rows) {
    const family = (id: string) =>
      id === page.id ||
      ancestors(pages, page.id).includes(id) ||
      ancestors(pages, id).includes(page.id)
    const refs = (value: unknown) =>
      [...new Set(strings(value).flatMap((id) => ids.get(id) ?? []))]
        .filter((id) => !family(id))
        .slice(0, WIKI_LIMITS.relations)

    page.depends = refs(raw.depends)
    page.related = refs(raw.related).filter((id) => !page.depends.includes(id))
  }

  return rows.map((row) => row.page)
}

/** The page itself and everything above it, nearest first. */
export function ancestors(pages: ReadonlyMap<string, WikiPage>, id: string): string[] {
  const path: string[] = []
  let at: string | undefined = id

  while (at && !path.includes(at)) {
    path.push(at)
    at = pages.get(at)?.parent
  }

  return path
}

/** Moves a page up until it fits the deepest level the book has. */
export function fitDepth(pages: ReadonlyMap<string, WikiPage>, page: WikiPage) {
  while (page.parent && ancestors(pages, page.parent).length >= WIKI_LIMITS.depth) {
    const above = pages.get(page.parent)?.parent

    if (above) page.parent = above
    else delete page.parent
  }
}
