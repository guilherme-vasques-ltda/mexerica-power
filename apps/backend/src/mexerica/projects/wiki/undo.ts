// Plans an undo of one version: only the visible blocks and pages it changed go back to what they
// were, and only while they still are what it left. Anything edited later stays as it is.
import { withoutPages } from './creation'
import { diffBlocks, sameBlock } from './schema'

import type { WikiBlock, WikiBook, WikiChange } from './schema'

export type UndoPart = {
  page: string
  title: string
  heading?: string
  kind: WikiChange['kind']
}
export type UndoPlan = { book: WikiBook; undone: UndoPart[]; notUndone: UndoPart[] }

export function planUndo(input: {
  current: WikiBook
  before: WikiBook
  after: WikiBook
  see: (book: WikiBook) => WikiBook
}): UndoPlan {
  const { current, before, after, see } = input
  const [seenNow, seenBefore, seenAfter] = [see(current), see(before), see(after)]
  const byId = (rows: readonly WikiBlock[]) => new Map(rows.map((block) => [block.id, block]))
  const [now, old, left] = [byId(current.blocks), byId(before.blocks), byId(after.blocks)]
  const [nowIds, oldIds, leftIds] = [seenNow, seenBefore, seenAfter].map(
    (book) => new Set(book.blocks.map((block) => block.id)),
  ) as [Set<string>, Set<string>, Set<string>]
  const titles = new Map(
    [...seenBefore.pages, ...seenAfter.pages, ...seenNow.pages].map((page) => [
      page.id,
      page.title,
    ]),
  )
  const undone: UndoPart[] = []
  const notUndone: UndoPart[] = []
  const part = (block: WikiBlock, kind: WikiChange['kind']): UndoPart => ({
    page: block.page,
    title: titles.get(block.page) ?? '',
    ...(block.heading ? { heading: block.heading } : {}),
    kind,
  })
  const blocks = new Map(now)
  const back = new Set<string>()
  const beforePages = new Set(before.pages.map((page) => page.id))

  for (const { id, kind } of diffBlocks(before.blocks, after.blocks)) {
    const was = old.get(id)
    const is = left.get(id)
    const live = now.get(id)

    if (kind === 'removed') {
      if (!was || !oldIds.has(id)) continue
      if (live) {
        if (nowIds.has(id) && !sameBlock(live, was)) notUndone.push(part(was, kind))
        continue
      }
      blocks.set(id, was)
      back.add(was.page)
      undone.push(part(was, kind))
      continue
    }
    if (!is || !leftIds.has(id)) continue
    const same = live && sameBlock(live, is)

    if (!same || (was && !oldIds.has(id))) {
      if (!live || nowIds.has(id)) notUndone.push(part(is, kind))
      continue
    }
    if (was) blocks.set(id, was)
    else blocks.delete(id)
    undone.push(part(is, kind))
  }
  const pages = [
    ...current.pages,
    ...before.pages.filter(
      (page) => back.has(page.id) && !current.pages.some((row) => row.id === page.id),
    ),
  ]
  const filled = new Set([...blocks.values()].map((block) => block.page))
  // A page the version added goes once nothing is left on it, hidden parts included.
  const empty = after.pages
    .map((page) => page.id)
    .filter((id) => !beforePages.has(id) && !filled.has(id))
  const kept = new Set(pages.map((page) => page.id))
  const order = new Map(before.blocks.map((block, index) => [block.id, index]))
  const book = withoutPages(
    { pages, blocks: inOrder([...blocks.values()], order).filter((block) => kept.has(block.page)) },
    new Set(empty),
  )

  return { book, undone, notUndone }
}

/** Blocks that came back go where they were among the others of their page. */
function inOrder(blocks: WikiBlock[], order: ReadonlyMap<string, number>): WikiBlock[] {
  const at = new Map(blocks.map((block, index) => [block.id, order.get(block.id) ?? index + 1e6]))

  return [...blocks].sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0))
}
