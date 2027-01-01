// Applies what the AI answered over the book as it is now: a person's block stays and gains a
// suggestion, a block the AI was not shown is left alone, and the server says where a text comes from.
import { fitDepth } from './outline'
import { WIKI_LIMITS, isItem, newId, partSources } from './schema'

import type { BlockDraft, UpdateReply } from './ai-parse'
import type { WikiBlock, WikiBook, WikiPage, WikiSource } from './schema'

export type WikiOp = {
  reply: UpdateReply
  /** Ids of the pages and blocks whose text was in the request. */
  shown: ReadonlySet<string>
  /** Everything the request carried: whoever reads the answer has to see all of it. */
  sources: WikiSource[]
  /** The same, with the paths a new page would be about. */
  pageSources: WikiSource[]
}

type Why = Map<string, { reason: string; sources: WikiSource[] }>

export function applyOps(
  book: WikiBook,
  ops: readonly WikiOp[],
  now: Date,
): WikiBook & { why: Why } {
  const pages = new Map(book.pages.map((page) => [page.id, page]))
  const blocks = [...book.blocks]
  const taken = new Set([...book.pages, ...book.blocks].map((row) => row.id))
  const why: Why = new Map()

  for (const { reply, shown, sources, pageSources } of ops) {
    const from = (page: string) => partSources(pages.get(page)?.sources ?? [], sources)
    const explain = (id: string, reason: string | undefined) => {
      if (reason) why.set(id, { reason, sources })
    }
    const add = (page: string, part: BlockDraft, reason?: string) => {
      if (blocks.length >= WIKI_LIMITS.blocks) return
      const { heading, text } = part
      const id = newId(heading ?? `${page}-intro`, taken)

      taken.add(id)
      explain(id, reason)
      blocks.push({
        id,
        page,
        ...(heading ? { heading } : {}),
        text,
        by: 'ai',
        sources: from(page),
      })
    }

    for (const { page, heading, text, remove, reason } of reply.parts) {
      if (!pages.has(page)) continue
      const at = blocks.findIndex((block) => block.page === page && block.heading === heading)
      const block = blocks[at]

      if (!block) {
        if (!remove) add(page, { ...(heading ? { heading } : {}), text }, reason)
        continue
      }
      if (!shown.has(block.id) || block.text === text) continue
      explain(block.id, reason)
      if (block.by !== 'ai')
        blocks[at] = {
          ...block,
          outdated: {
            at: now,
            sources: from(page),
            ...(reason ? { reason } : {}),
            ...(remove ? {} : { suggestion: text }),
          },
        }
      else if (remove) blocks.splice(at, 1)
      else blocks[at] = { ...block, text, sources: from(page) } satisfies WikiBlock
    }
    for (const { parent, title, about, blocks: parts } of reply.newPages) {
      if (pages.size >= WIKI_LIMITS.pages) continue
      // An address outlives the note it could tell of.
      const id = newId(pageSources.some(isItem) ? 'page' : title, taken)
      const page: WikiPage = {
        id,
        ...(parent && pages.has(parent) ? { parent } : {}),
        title,
        about,
        depends: [],
        related: [],
        sources: pageSources,
        changedAt: now,
      }

      taken.add(id)
      pages.set(id, page)
      fitDepth(pages, page)
      for (const part of parts) add(id, part, about)
    }
  }

  return { pages: [...pages.values()], blocks, why }
}
