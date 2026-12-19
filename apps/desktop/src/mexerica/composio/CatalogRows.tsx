import { useVirtualizer } from '@tanstack/react-virtual'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { BrowseCard } from './browse-card'
import type { CategoryPick } from './catalog-pick'
import type { ReactNode } from 'react'

/** What a section's title offers beside it: the whole category, when only its first few show. */
export type BlockAction = { label: string; onClick: () => void }

/** A section of the list: its title and the cards read so far. */
export type CatalogBlock = {
  id: CategoryPick | 'popular'
  title: string
  cards: readonly BrowseCard[]
  action?: BlockAction
}

type Row =
  | { kind: 'title'; key: string; id: CatalogBlock['id']; title: string; action?: BlockAction }
  | { kind: 'cards'; key: string; id: CatalogBlock['id']; cards: readonly ReactNode[] }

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
  return blocks.flatMap(({ id, title, cards, action }) => [
    { kind: 'title' as const, key: `t-${id}`, id, title, action },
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

function Title({ title, action }: { title: string; action?: BlockAction }) {
  return (
    <div className="flex items-baseline justify-between gap-3 pb-2 pt-4 first:pt-0">
      <h2 className="text-[13px] font-medium text-main">{title}</h2>
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="rounded-md text-[12px] text-secondary transition-colors hover:text-main focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          {action.label}
        </button>
      )}
    </div>
  )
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
              <Title title={row.title} action={row.action} />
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
        blocks.map(({ id, title, cards, action }) => (
          <section key={id} data-category={id} className="pb-2">
            <Title title={title} action={action} />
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
