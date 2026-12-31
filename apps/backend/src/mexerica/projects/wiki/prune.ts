// Takes out of the book what came from something that left the project: a forgotten note, a removed
// repository, a deleted document. Its text goes at once and the page is written again without it.
import { plainName, sanitizeWikiLinks } from './access'
import { withoutPages } from './creation'
import { WIKI_LIMITS } from './schema'

import type { WikiBlock, WikiBook, WikiPage, WikiSource } from './schema'

export type Pruned = { book: WikiBook; rewrite: string[]; rename: string[] }

export function pruneBook(
  book: WikiBook,
  alive: (source: WikiSource) => boolean,
  project: string,
): Pruned {
  const dead = (sources: readonly WikiSource[] = []) => !sources.every(alive)
  const ids = (pages: readonly WikiPage[]) => new Set(pages.map((page) => page.id))
  const gone = ids(book.pages.filter((page) => !page.sources.some(alive)))
  const partly = ids(book.pages.filter((page) => dead(page.sources) && !gone.has(page.id)))
  const unnamed = ids(book.pages.filter((page) => partly.has(page.id) || dead(page.named)))
  // A person's text is never deleted: it stays stored, hidden while its source is gone.
  const leaves = (block: WikiBlock) =>
    block.by === 'ai' && (dead(block.sources) || partly.has(block.page))
  const rewrite = new Set([...partly, ...book.blocks.filter(leaves).map((block) => block.page)])
  const kept = book.blocks.filter((block) => !leaves(block))
  const names = new Map(
    book.pages
      .filter((page) => unnamed.has(page.id))
      .map((page) => [page.id, nameFor(page, kept, alive, project)]),
  )
  const all = ids(book.pages)
  const pages = book.pages.map(({ named, ...page }): WikiPage => {
    const name = names.get(page.id)

    if (name === undefined) return { ...page, ...(named ? { named } : {}) }

    return { ...page, title: name, about: name, sources: page.sources.filter(alive) }
  })
  const blocks = kept.map(({ outdated, ...block }) => ({
    ...block,
    text: block.by === 'ai' ? sanitizeWikiLinks(block.text, all, new Set(), names) : block.text,
    ...(outdated && !dead(outdated.sources) ? { outdated } : {}),
  }))

  return {
    book: withoutPages({ pages: pages.map((page) => restored(page, book, gone)), blocks }, gone),
    rewrite: [...rewrite].filter((id) => !gone.has(id)),
    rename: [...unnamed].filter((id) => !gone.has(id)),
  }
}

/** Its own first words, or where it comes from, until the page gets a title again. */
function nameFor(
  page: WikiPage,
  blocks: readonly WikiBlock[],
  alive: (source: WikiSource) => boolean,
  project: string,
): string {
  const words = plainName(
    page.id,
    blocks.filter((block) => block.sources.every(alive)),
  )
  const first = page.sources.find(alive)

  if (words !== '…') return words

  return (first?.kind === 'repo' ? `${first.repo}: ${first.paths[0] ?? ''}` : project).slice(
    0,
    WIKI_LIMITS.pageTitle,
  )
}

/** A page that leaves whole keeps its sources, so one held by a person's text stays hidden. */
const restored = (page: WikiPage, book: WikiBook, gone: ReadonlySet<string>) =>
  gone.has(page.id) ? (book.pages.find((row) => row.id === page.id) ?? page) : page
