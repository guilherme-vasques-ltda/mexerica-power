import { useVirtualizer } from '@tanstack/react-virtual'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { BrowseCard } from './browse-card'
import type { CategoryPick } from './catalog-pick'
import type { ReactNode } from 'react'

/** A section of the list: its title and the cards read so far. */
export type CatalogBlock = { id: CategoryPick; title: string; cards: readonly BrowseCard[] }

type Row =
  | { kind: 'title'; key: string; id: CategoryPick; title: string }
  | { kind: 'cards'; key: string; id: CategoryPick; cards: readonly ReactNode[] }

/** The narrowest a card gets: four fit the modal's usual width, more on a wider one. */
const CARD_MIN = 150
const GAP = 8
const CARD_HEIGHT = 74
const TITLE_HEIGHT = 40
/** Below this many rows every row is drawn; above it, only the ones in view. */
const VIRTUAL_FROM = 40

function columnsFor(width: number) {
  return Math.max(1, Math.floor((width + GAP) / (CARD_MIN + GAP)))
}

function scrollParent(node: HTMLElement | null): HTMLElement | null {
  for (let at = node?.parentElement ?? null; at; at = at.parentElement) {
    if (/(auto|scroll)/u.test(getComputedStyle(at).overflowY)) return at
  }

  return null
}

function rowsOf(blocks: readonly CatalogBlock[], columns: number): Row[] {
  return blocks.flatMap(({ id, title, cards }) => [
    { kind: 'title' as const, key: `t-${id}`, id, title },
    ...Array.from({ length: Math.ceil(cards.length / columns) }, (_, row) => ({
      kind: 'cards' as const,
      key: `c-${id}-${String(row)}`,
      id,
      cards: cards.slice(row * columns, (row + 1) * columns).map(({ node }) => node),
    })),
  ])
}

function Cards({ columns, children }: { columns: number; children: ReactNode }) {
  return (
    <div
      className="grid"
      style={{ gap: GAP, gridTemplateColumns: `repeat(${String(columns)}, minmax(0, 1fr))` }}
    >
      {children}
    </div>
  )
}

/** Cards still on their way: the shape of a card, so the grid does not jump when they come. */
export function CardSkeletons({ columns, count }: { columns: number; count: number }) {
  return (
    <Cards columns={columns}>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          aria-hidden
          data-skeleton
          className="animate-pulse rounded-xl border border-line-control/40 bg-state-hover/40"
          style={{ height: CARD_HEIGHT }}
        />
      ))}
    </Cards>
  )
}

function Title({ title }: { title: string }) {
  return <h2 className="pb-2 pt-4 text-[13px] font-medium text-main first:pt-0">{title}</h2>
}

/** Calls `onNear` when the end of the list comes within a screen of the view, as the person scrolls. */
function Sentinel({ onNear }: { onNear: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const near = useRef(onNear)

  useEffect(() => {
    near.current = onNear
  })
  useEffect(() => {
    const node = ref.current

    if (!node) return
    if (typeof IntersectionObserver === 'undefined') {
      near.current()

      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some(({ isIntersecting }) => isIntersecting)) near.current()
      },
      { root: scrollParent(node), rootMargin: '600px 0px' },
    )

    observer.observe(node)

    return () => observer.disconnect()
  })

  return <div ref={ref} aria-hidden className="h-px" />
}

function VirtualRows({ rows, columns }: { rows: Row[]; columns: number }) {
  const list = useRef<HTMLDivElement>(null)
  const [scroller, setScroller] = useState<HTMLElement | null>(null)
  const [margin, setMargin] = useState(0)

  useLayoutEffect(() => {
    const parent = scrollParent(list.current)

    setScroller(parent)
    if (parent && list.current) {
      setMargin(
        list.current.getBoundingClientRect().top -
          parent.getBoundingClientRect().top +
          parent.scrollTop,
      )
    }
  }, [])
  const virtualizer = useVirtualizer({
    count: rows.length,
    getItemKey: (index) => rows[index].key,
    getScrollElement: () => scroller,
    estimateSize: (index) => (rows[index].kind === 'title' ? TITLE_HEIGHT : CARD_HEIGHT + GAP),
    scrollMargin: margin,
    overscan: 6,
  })

  return (
    <div ref={list} className="relative" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((item) => {
        const row = rows[item.index]

        return (
          <div
            key={item.key}
            ref={virtualizer.measureElement}
            data-index={item.index}
            data-category={row.id}
            className="absolute left-0 top-0 w-full"
            style={{ transform: `translateY(${String(item.start - margin)}px)` }}
          >
            {row.kind === 'title' ? (
              <Title title={row.title} />
            ) : (
              <div style={{ paddingBottom: GAP }}>
                <Cards columns={columns}>{row.cards}</Cards>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/**
 * The Connectors list: each section's title over its cards, at least four to a row when the
 * window allows. A long list draws only the rows in view, and when more is on the server it is
 * read as the person scrolls near the end, with card-shaped placeholders meanwhile.
 */
export function CatalogRows({
  blocks,
  more,
  onNear,
}: {
  blocks: readonly CatalogBlock[]
  /** More cards are still on the server. */
  more: boolean
  onNear: () => void
}) {
  const frame = useRef<HTMLDivElement>(null)
  const [columns, setColumns] = useState(4)

  useLayoutEffect(() => {
    const node = frame.current

    if (!node) return
    const measure = () => {
      if (node.clientWidth > 0) setColumns(columnsFor(node.clientWidth))
    }

    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)

    observer.observe(node)

    return () => observer.disconnect()
  }, [])
  const rows = rowsOf(blocks, columns)

  return (
    <div ref={frame} className="min-w-0">
      {rows.length > VIRTUAL_FROM ? (
        <VirtualRows rows={rows} columns={columns} />
      ) : (
        blocks.map(({ id, title, cards }) => (
          <section key={id} data-category={id} className="pb-2">
            <Title title={title} />
            <Cards columns={columns}>{cards.map(({ node }) => node)}</Cards>
          </section>
        ))
      )}
      {more && (
        <>
          <div className="pt-2">
            <CardSkeletons columns={columns} count={columns * 2} />
          </div>
          <Sentinel onNear={onNear} />
        </>
      )}
    </div>
  )
}
