// The book of a project Wiki: pages as a tree in reading order, relations between pages,
// and a search that ignores accents and returns the excerpt around the match.
import { mapLinks } from './links.ts'

import type { WikiBlock, WikiPage } from '../../../../shared/mexerica/project-wiki.ts'

export type FlatPage = { page: WikiPage; level: number }

export type RelationKind = 'need' | 'used' | 'also'

export const RELATION_KINDS: RelationKind[] = ['need', 'used', 'also']

export type Relations = {
  need: WikiPage[]
  used: WikiPage[]
  also: WikiPage[]
}

export type SearchHit = {
  page: WikiPage
  titleMatch: boolean
  excerpt?: {
    before: string
    match: string
    after: string
    clippedStart: boolean
    clippedEnd: boolean
  }
  summary?: string
}

export const textKey = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

export const pageById = (pages: WikiPage[], id: string | undefined) =>
  id ? pages.find((page) => page.id === id) : undefined

/**
 * Pages directly under `parentId` (roots when null), in the order the server lists them. A page
 * whose parent is not visible is shown at the top level so it is never lost.
 */
export function childrenOf(pages: WikiPage[], parentId: string | null): WikiPage[] {
  const known = new Set(pages.map((page) => page.id))

  return pages.filter((page) =>
    parentId === null ? !page.parent || !known.has(page.parent) : page.parent === parentId,
  )
}

/** Pages as the reader meets them: each chapter, then the pages inside it. */
export function readingOrder(pages: WikiPage[]): FlatPage[] {
  const out: FlatPage[] = []
  const seen = new Set<string>()
  const walk = (parentId: string | null, level: number) => {
    for (const page of childrenOf(pages, parentId)) {
      if (seen.has(page.id)) continue
      seen.add(page.id)
      out.push({ page, level })
      walk(page.id, level + 1)
    }
  }

  walk(null, 0)
  for (const page of pages)
    if (!seen.has(page.id)) {
      seen.add(page.id)
      out.push({ page, level: 0 })
    }

  return out
}

/** Strict ancestors, from the top chapter to the direct parent. */
export function ancestorsOf(pages: WikiPage[], id: string | undefined): WikiPage[] {
  const out: WikiPage[] = []
  const seen = new Set<string>()
  let current = pageById(pages, id)?.parent

  while (current && !seen.has(current)) {
    seen.add(current)
    const page = pageById(pages, current)

    if (!page) break
    out.unshift(page)
    current = page.parent
  }

  return out
}

export function chapterOf(pages: WikiPage[], id: string | undefined): WikiPage | undefined {
  const page = pageById(pages, id)

  if (!page) return undefined

  return ancestorsOf(pages, id)[0] ?? page
}

export function chapterIndex(pages: WikiPage[], id: string | undefined): number {
  const chapter = chapterOf(pages, id)

  return chapter ? childrenOf(pages, null).findIndex((page) => page.id === chapter.id) : -1
}

/** "Leia antes", "Quem usa" and "Veja também", without a parent, a child, itself or duplicates. */
export function relationsOf(pages: WikiPage[], page: WikiPage): Relations {
  const children = new Set(childrenOf(pages, page.id).map((child) => child.id))
  const near = pages.filter(
    (other) => other.id === page.id || other.id === page.parent || children.has(other.id),
  )
  const nearIds = new Set(near.map((other) => other.id))
  const others = pages.filter((other) => !nearIds.has(other.id))
  const dep = new Set(page.depends)
  const related = new Set(page.related)
  const need = others.filter((other) => dep.has(other.id))
  const needIds = new Set(need.map((other) => other.id))
  const used = others.filter((other) => !needIds.has(other.id) && other.depends.includes(page.id))
  const usedIds = new Set(used.map((other) => other.id))
  const also = others.filter(
    (other) =>
      !needIds.has(other.id) &&
      !usedIds.has(other.id) &&
      (related.has(other.id) || other.related.includes(page.id)),
  )

  return { need, used, also }
}

/** The page's parts in reading order. */
export const blocksOfPage = (blocks: WikiBlock[], pageId: string) =>
  blocks.filter((block) => block.page === pageId)

const inline = (text: string) =>
  mapLinks(text, (label) => label)
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|\s)[*_]([^*_]+)[*_]/g, '$1$2')

function isDivider(line: string) {
  const trimmed = line.trim()

  if (!trimmed.includes('|')) return false
  const body = trimmed.startsWith('|') ? trimmed.slice(1) : trimmed
  const inner = body.endsWith('|') ? body.slice(0, -1) : body

  if (inner.length === 0) return false
  for (const character of inner)
    if (
      character !== '|' &&
      character !== '-' &&
      character !== ':' &&
      character !== ' ' &&
      character !== '\t'
    )
      return false

  return true
}

/** Markdown as the reader sees it, for body search and excerpts. */
export function plainText(markdown: string): string {
  const lines = markdown
    .replace(/```[^\n]*\n?/g, '')
    .split('\n')
    .filter((line) => !isDivider(line))

  return lines
    .map((line) =>
      inline(
        line
          .replace(/^\s{0,3}#{1,6}\s+/u, '')
          .replace(/^\s*>\s?/u, '')
          .replace(/^\s*[-*+]\s+/u, '')
          .replace(/^\s*\d+\.\s+/u, '')
          .replace(/\|/g, ' '),
      ),
    )
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function bodyOf(blocks: WikiBlock[]): string {
  return blocks
    .map((block) => (block.heading ? block.heading + '. ' : '') + plainText(block.text))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Pages whose title or text contains `query`, ignoring accents; title matches come first. */
export function searchBook(
  pages: WikiPage[],
  blocks: WikiBlock[],
  query: string,
  limit = 20,
): SearchHit[] {
  const needle = textKey(query.trim())

  if (!needle) return []
  const hits: SearchHit[] = []

  for (const { page } of readingOrder(pages)) {
    const titleMatch = textKey(page.title).includes(needle)
    const body = bodyOf(blocksOfPage(blocks, page.id))
    const at = textKey(body).indexOf(needle)

    if (!titleMatch && at < 0) continue
    if (!titleMatch) {
      const from = Math.max(0, at - 36)
      const end = at + needle.length

      hits.push({
        page,
        titleMatch,
        excerpt: {
          before: body.slice(from, at),
          match: body.slice(at, end),
          after: body.slice(end, end + 90),
          clippedStart: from > 0,
          clippedEnd: end + 90 < body.length,
        },
      })
    } else hits.push({ page, titleMatch, summary: page.about })
  }

  return hits
    .map((hit, index) => ({ hit, index }))
    .sort(
      (a, b) =>
        (a.hit.titleMatch === b.hit.titleMatch ? 0 : a.hit.titleMatch ? -1 : 1) ||
        a.index - b.index,
    )
    .slice(0, limit)
    .map(({ hit }) => hit)
}
