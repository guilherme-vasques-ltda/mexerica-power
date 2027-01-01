// The map of the book: chapters as rim segments, pages as labels on both sides.
import { useLayoutEffect, useMemo, useRef, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { RELATION_KINDS, relationsOf as relationsOfPages } from './book'
import { mapEdges, mapEdgePath } from './map-edges'
import { mapLayout } from './map-layout'
import { WikiBar } from './WikiBar'
import { RelationLine } from './WikiGlyphs'

import type { WikiPage } from '../../../../shared/mexerica/project-wiki.ts'
import type { MapNode } from './map-layout'
import type { RelationKind } from './book'
import type { KeyboardEvent } from 'react'

const LABEL_HEIGHT = 22

export function WikiMap({
  pages,
  pick,
  onPick,
  onOpenPage,
  onMap,
  onOpenChanges,
  onOpenSettings,
  onAsk,
}: {
  pages: WikiPage[]
  pick?: string
  onPick?: (pageId: string) => void
  onOpenPage: (pageId: string) => void
  onMap: () => void
  onOpenChanges: (pageId?: string) => void
  onOpenSettings: () => void
  onAsk?: () => void
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [selected, setSelected] = useState<string>()
  const [hoverId, setHoverId] = useState<string>()
  const rtl = document.documentElement.dir === 'rtl'

  useLayoutEffect(() => {
    const element = wrap.current

    if (!element) return
    const measure = () => {
      const next = element.clientWidth > 0 ? element.clientWidth : 1200

      setWidth((current) => (current === next ? current : next))
    }

    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)

    observer.observe(element)

    return () => observer.disconnect()
  }, [])

  const layout = useMemo(
    () => mapLayout(pages, Math.max(0, (width || 1200) - 40), rtl),
    [pages, width, rtl],
  )
  const selectedId = selected && pages.some((page) => page.id === selected) ? selected : pick
  const active =
    pages.find((page) => page.id === hoverId) ??
    pages.find((page) => page.id === selectedId) ??
    layout.nodes[0]?.page

  if (!active) return null

  const { edges, near } = mapEdges(layout, pages, active)
  const relations = relationsOfPages(pages, active)
  const chapter = layout.nodes.find((node) => node.page.id === active.id)?.chapter.id

  const point = (side: -1 | 1, radius: number, angle: number) => ({
    x: layout.cx + side * radius * Math.sin(angle),
    y: layout.cy - radius * Math.cos(angle),
  })
  const sidePoint = (node: MapNode) => {
    const x = node.side < 0 ? layout.lx - 2 : layout.rx + 2

    return { x, y: node.y }
  }
  const relationLabel: Record<RelationKind, string> = {
    need: t('Read before'),
    used: t('Who uses it'),
    also: t('See also'),
  }
  const labels = layout.nodes.map((node) => node.page.id)
  const select = (id: string) => {
    setSelected(id)
    setHoverId(undefined)
    onPick?.(id)
  }
  const focusLabel = (id: string) => {
    const button = wrap.current?.querySelector<HTMLElement>(`[data-wiki-label="${CSS.escape(id)}"]`)

    button?.focus()
  }
  const onLabelKeyDown = (event: KeyboardEvent<HTMLButtonElement>, id: string) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter'].includes(event.key)) return
    if (event.key === 'Enter') {
      if (selectedId === id) onOpenPage(id)
      event.preventDefault()

      return
    }
    const at = labels.indexOf(id)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? labels.length - 1
          : Math.max(0, Math.min(labels.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))
    const chosen = labels[next]

    if (!chosen) return
    select(chosen)
    focusLabel(chosen)
    event.preventDefault()
  }

  const dotClass = (id: string) => (id === active.id ? 'pick' : near.has(id) ? 'lit' : 'dim')

  return (
    <>
      <WikiBar
        crumb={<span>{t('Map of relations')}</span>}
        isMap
        onAsk={onAsk}
        onMap={onMap}
        onOpenChanges={onOpenChanges}
        onOpenSettings={onOpenSettings}
      />
      <section aria-live="polite" className="flex shrink-0 items-center gap-4 px-5 pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[18px] leading-[1.3] font-semibold text-primary">{active.title}</h2>
          <p className="text-[13px] text-secondary">{active.about}</p>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-secondary">
            {RELATION_KINDS.some((kind) => relations[kind].length > 0) ? (
              RELATION_KINDS.filter((kind) => relations[kind].length > 0).map((kind) => (
                <span key={kind} className="inline-flex items-center gap-1.5">
                  <RelationLine kind={kind} />
                  {relationLabel[kind]}: {relations[kind].length}
                </span>
              ))
            ) : (
              <span>{t('No relations with other chapters.')}</span>
            )}
          </p>
        </div>
        <Button size="sm" onClick={() => onOpenPage(active.id)}>
          {t('Open page')}
        </Button>
      </section>
      <div
        ref={wrap}
        className="scrollbar-thin relative flex min-h-0 flex-1 overflow-auto"
        onPointerLeave={() => setHoverId(undefined)}
      >
        <div style={{ width: layout.W, height: layout.H }} className="wiki-map-c">
          <svg aria-hidden="true">
            {layout.segs.map((seg) => {
              const edge = 0.02
              const from = seg.a0 + edge
              const to = seg.a1 - edge
              const mid = (from + to) / 2
              const radius = layout.rad - 12
              const start = point(seg.side, 16, mid)
              const first = point(seg.side, radius, from)
              const last = point(seg.side, radius, to)

              return (
                <path
                  key={`seg-${seg.chapter.id}`}
                  className={`wiki-seg${seg.chapter.id === chapter ? ' on' : ''}`}
                  data-wiki-chapter={seg.chapter.id}
                  strokeLinejoin="round"
                  d={`M${start.x.toFixed(1)} ${start.y.toFixed(1)} L${first.x.toFixed(1)} ${first.y.toFixed(1)} A${radius} ${radius} 0 0 ${seg.side > 0 ? 1 : 0} ${last.x.toFixed(1)} ${last.y.toFixed(1)}Z`}
                />
              )
            })}
            <circle className="wiki-rind" cx={layout.cx} cy={layout.cy} r={layout.rad} />
            {layout.nodes.map((node) => {
              const endpoint = sidePoint(node)
              const classes =
                node.page.id === active.id ? 'pick' : near.has(node.page.id) ? 'lit' : ''

              return (
                <path
                  key={`ray-${node.page.id}`}
                  className={`wiki-ray ${classes}`}
                  data-wiki-ray={node.page.id}
                  d={`M${node.px.toFixed(1)} ${node.py.toFixed(1)} C${(node.px + node.side * 26).toFixed(1)} ${node.py.toFixed(1)} ${(endpoint.x - node.side * 34).toFixed(1)} ${node.y} ${endpoint.x} ${node.y}`}
                />
              )
            })}
            {edges
              .filter((edge) => !edge.kind)
              .map((edge) => (
                <path
                  key={`edge-${edge.key}`}
                  className="wiki-cd"
                  data-wiki-edge={edge.key}
                  d={mapEdgePath(edge.a, edge.b, layout.cx, layout.cy)}
                />
              ))}
            {edges
              .filter((edge) => edge.kind)
              .map((edge) => (
                <path
                  key={`edge-${edge.key}`}
                  className={`wiki-cd k-${edge.kind}`}
                  data-wiki-edge={edge.key}
                  d={mapEdgePath(edge.a, edge.b, layout.cx, layout.cy)}
                />
              ))}
            {layout.segs.map((seg) => {
              const mid = (seg.a0 + seg.a1) / 2
              const label = point(seg.side, layout.rad - 32, mid)

              return (
                <text
                  key={`num-${seg.chapter.id}`}
                  className={`wiki-segn${seg.chapter.id === chapter ? ' on' : ''}`}
                  x={label.x.toFixed(1)}
                  y={label.y.toFixed(1)}
                >
                  {seg.chapterIndex + 1}
                </text>
              )
            })}
            {layout.nodes.map((node) => (
              <circle
                key={`dot-${node.page.id}`}
                className={`wiki-dot ${dotClass(node.page.id)}`}
                data-wiki-dot={node.page.id}
                cx={node.px.toFixed(1)}
                cy={node.py.toFixed(1)}
                r="3"
              />
            ))}
          </svg>
          {layout.nodes.map((node) => {
            const label = (node.level === 0 ? `${node.chapterIndex + 1}. ` : '') + node.page.title
            const state =
              node.page.id === active.id ? 'pick' : near.has(node.page.id) ? 'lit' : 'dim'
            const maxWidth = (node.side < 0 ? layout.lx : layout.W - layout.rx) - 4

            return (
              <button
                key={node.page.id}
                type="button"
                data-wiki-label={node.page.id}
                aria-pressed={node.page.id === selectedId}
                tabIndex={node.page.id === selectedId ? 0 : -1}
                className={`wiki-label ${node.side < 0 ? 'text-end' : 'text-start'} ${
                  node.level === 0 ? 'wiki-label-ct' : ''
                } wiki-label-${state}`}
                style={{
                  top: node.y - LABEL_HEIGHT / 2,
                  ...(node.side < 0
                    ? { right: layout.W - layout.lx + 2 }
                    : { left: layout.rx + 2 }),
                  maxWidth,
                }}
                onFocus={() => setHoverId(node.page.id)}
                onBlur={() => setHoverId(undefined)}
                onPointerEnter={() => setHoverId(node.page.id)}
                onPointerLeave={() => setHoverId(undefined)}
                onClick={() => select(node.page.id)}
                onDoubleClick={() => {
                  select(node.page.id)
                  onOpenPage(node.page.id)
                }}
                onKeyDown={(event) => onLabelKeyDown(event, node.page.id)}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}
