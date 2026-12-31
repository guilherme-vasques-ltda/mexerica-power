// Gives a title again to pages that lost theirs because a note, deliverable or Work it may have told
// of is gone. The new title comes from the text the page has now, which stays as it is.
import { parsePageNames } from './ai-parse'
import { namePrompt } from './ai-prompt'
import { bookIndex, groupPages } from './book-visibility'
import { RunFailure } from './run'
import { WIKI_LIMITS, namedBy } from './schema'
import { pageText } from './update-request'

import type { PageName } from './ai-parse'
import type { WikiRun } from './run'
import type { WikiPage } from './schema'

/** Links that carry the name a page had for the time being take the new one. */
const relabel = (text: string, pages: readonly WikiPage[], names: ReadonlyMap<string, PageName>) =>
  pages.reduce((words, { id, title }) => {
    const name = names.get(id)

    return name
      ? words.replaceAll(`[${title}](wiki:${id})`, () => `[${name.title}](wiki:${id})`)
      : words
  }, text)

export async function nameBook(run: WikiRun) {
  const lost = new Set(run.wiki.toName)

  if (!lost.size) return
  const { pages, blocks } = await run.view()
  const todo = pages.filter(
    (page) => lost.has(page.id) && blocks.some((block) => block.page === page.id),
  )

  for (const group of groupPages(todo, run.closed, WIKI_LIMITS.createGroup)) {
    const asked = new Set(group.pages.map((page) => page.id))
    const book = await run.view(group.signature)
    const shown = book.blocks.filter((block) => asked.has(block.page))
    const names = await parsePageNames(
      await run.ask(
        namePrompt({
          index: bookIndex(book.pages),
          data: [...asked].map((id) => `=== ${id}\n${pageText(id, shown)}`).join('\n\n'),
        }),
      ),
      asked,
    )

    if (!names) throw new RunFailure('ai_failed', true)
    const told = [...group.pages, ...shown].flatMap((row) => row.sources)

    await run.save({
      draft: true,
      apply: (current) => ({
        pages: current.pages.map(({ named, ...page }) => {
          const name = names.get(page.id)

          return name
            ? { ...page, ...name, ...namedBy(told, page.sources) }
            : { ...page, ...(named ? { named } : {}) }
        }),
        blocks: current.blocks.map((block) =>
          block.by === 'ai' ? { ...block, text: relabel(block.text, current.pages, names) } : block,
        ),
        set: { toName: (current.toName ?? []).filter((id) => !names.has(id)) },
      }),
    })
  }
}
