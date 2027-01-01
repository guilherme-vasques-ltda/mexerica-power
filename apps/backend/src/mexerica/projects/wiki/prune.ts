// Takes out of the book what came from something that left the project: a forgotten note, a removed
// repository, a deleted document. Its text and title go at once and the page is written again.
import { withoutPages } from './creation'
import { UNTITLED } from './schema'

import type { WikiBlock, WikiBook, WikiPage, WikiSource } from './schema'

export function pruneBook(
  book: WikiBook,
  alive: (source: WikiSource) => boolean,
): { book: WikiBook; rewrite: string[] } {
  const dead = (sources: readonly WikiSource[]) => !sources.every(alive)
  const ids = (pages: readonly WikiPage[]) => new Set(pages.map((page) => page.id))
  const gone = ids(book.pages.filter((page) => !page.sources.some(alive)))
  const partly = ids(book.pages.filter((page) => dead(page.sources) && !gone.has(page.id)))
  // A person's text is never deleted: it stays stored, hidden while its source is gone.
  const leaves = (block: WikiBlock) =>
    block.by === 'ai' && (dead(block.sources) || partly.has(block.page))
  const rewrite = new Set([...partly, ...book.blocks.filter(leaves).map((block) => block.page)])
  const pages = book.pages.map((page) =>
    partly.has(page.id)
      ? { ...page, title: UNTITLED, about: UNTITLED, sources: page.sources.filter(alive) }
      : page,
  )
  const blocks = book.blocks
    .filter((block) => !leaves(block))
    .map(({ outdated, ...block }) => ({
      ...block,
      ...(outdated && !dead(outdated.sources) ? { outdated } : {}),
    }))

  return {
    book: withoutPages({ pages, blocks }, gone),
    rewrite: [...rewrite].filter((id) => !gone.has(id)),
  }
}
