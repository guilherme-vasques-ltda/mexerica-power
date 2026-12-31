// Takes out of the book what came from something that left the project: a forgotten note, a removed
// repository, a deleted document. Its text goes at once and the page is written again without it.
import { withoutPages } from './creation'
import { WIKI_LIMITS } from './schema'

import type { WikiBook, WikiSource } from './schema'

export function pruneBook(
  book: WikiBook,
  alive: (source: WikiSource) => boolean,
  project: string,
): { book: WikiBook; rewrite: string[] } {
  const dead = (row: { sources: WikiSource[] }) => !row.sources.every(alive)
  const lost = book.pages.filter(dead)
  const renamed = new Set(lost.filter((page) => page.sources.some(alive)).map((page) => page.id))
  const gone = new Set(lost.filter((page) => !renamed.has(page.id)).map((page) => page.id))
  // A person's text is never deleted: it stays stored, hidden while its source is gone.
  const leaves = (block: WikiBook['blocks'][number]) =>
    block.by === 'ai' && (dead(block) || renamed.has(block.page))
  const rewrite = new Set([...renamed, ...book.blocks.filter(leaves).map((block) => block.page)])

  return {
    book: withoutPages(
      {
        pages: book.pages.map((page) => {
          if (!renamed.has(page.id)) return page
          const sources = page.sources.filter(alive)
          const [first] = sources
          // The title and sentence may come from what left, so they go until the page is rewritten.
          const name = (
            first?.kind === 'repo' ? `${first.repo}: ${first.paths[0] ?? ''}` : project
          ).slice(0, WIKI_LIMITS.pageTitle)

          return { ...page, title: name, about: name, sources }
        }),
        blocks: book.blocks.filter((block) => !leaves(block)),
      },
      gone,
    ),
    rewrite: [...rewrite].filter((id) => !gone.has(id)),
  }
}
