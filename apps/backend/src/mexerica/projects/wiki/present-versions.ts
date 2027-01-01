// Versions and their differences, with only what the reader sees in each of them.
import { wikiEyes } from './access'
import { CREATION, sourcesOf } from './schema'
import { planUndo } from './undo'

import type { ProjectDoc } from '../schema'
import type { WikiEyes } from './access'
import type { WikiBlock, WikiBook, WikiVersionDoc } from './schema'

/** What `viewerId` sees of every given book, checked once. */
export const eyesFor = (project: ProjectDoc, viewerId: string, books: readonly WikiBook[]) =>
  wikiEyes(project, viewerId, books.flatMap(sourcesOf))

const byId = (blocks: readonly WikiBlock[]) => new Map(blocks.map((block) => [block.id, block]))

export function versionView(
  eyes: WikiEyes,
  row: WikiVersionDoc,
  previous: WikiVersionDoc | undefined,
  current: WikiBook,
  texts = false,
) {
  const after = eyes.book(row)
  const before = eyes.book(previous ?? { pages: [], blocks: [] })
  const [next, old] = [byId(after.blocks), byId(before.blocks)]
  const titles = new Map([...before.pages, ...after.pages].map((page) => [page.id, page.title]))
  const changes = row.changes.flatMap(({ id, kind, reason, sources = [] }) => {
    const block = (kind === 'removed' ? old : next).get(id)

    if (!block) return []

    return [
      {
        id,
        page: block.page,
        title: titles.get(block.page) ?? '',
        ...(block.heading ? { heading: block.heading } : {}),
        kind,
        ...(reason && eyes.sees(sources) ? { reason } : {}),
        ...(texts ? { before: old.get(id)?.text ?? null, after: next.get(id)?.text ?? null } : {}),
      },
    ]
  })
  const created = row.reasons.includes(CREATION)

  return {
    revision: row.revision,
    author: row.author,
    at: row.at.toISOString(),
    ...(created ? { created: true as const } : {}),
    ...(row.undoOf ? { undoOf: row.undoOf } : {}),
    canUndo:
      Boolean(previous) &&
      planUndo({ current, before: previous!, after: row, see: eyes.book }).undone.length > 0,
    changes,
  }
}
