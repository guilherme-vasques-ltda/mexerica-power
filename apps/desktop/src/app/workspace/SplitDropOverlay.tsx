// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clsx } from 'clsx'
import {
  ArrowLeftRight,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PanelTop,
  SquareArrowDown,
} from 'lucide-react'
import { useEffect, useState } from 'react'

import { t } from '../../i18n'
import { dropDecision } from '../../mexerica/split-drop/dropDecision'
import { swapText } from '../../mexerica/split-drop/swapText'

import { PANE_DRAG_TYPE, PREVIEW_PANE, SESSION_DRAG_TYPE, dropZone } from './splitLayout'
import { GLIDE } from './usePaneDropPreview'

import type { DragSeed, DragSource, DropDecision } from '../../mexerica/split-drop/dropDecision'
import type { DropPreview, DropZone, PaneRect } from './splitLayout'
import type { WorkspaceStore } from './store/workspaceStore'
import type { Dispatch, DragEvent, SetStateAction } from 'react'

/**
 * Covers the panes while a sidebar chat or a pane's grip is dragged, and shows
 * where it would land: an edge splits that side, the middle swaps two panes
 * or replaces the chat (swaps, if it is open in another). The panes move to where the drop would leave them, so
 * the result is visible before letting go; zones stay on the panes' old places.
 * Other drags (files into the composer) never mount it.
 */
export function SplitDropOverlay({
  rects,
  placed,
  onPreview,
  stores,
  split,
  place,
}: {
  rects: PaneRect[]
  placed: Map<string, PaneRect>
  onPreview: Dispatch<SetStateAction<DropPreview | null>>
  stores: Map<string, WorkspaceStore>
  split: (side: Exclude<DropZone, 'center'>, from: string, seed: DragSeed) => string | null
  place: (target: string, id: string, zone: DropZone) => void
}) {
  const [drag, setDrag] = useState<DragSource | null>(null)
  const [hover, setHover] = useState<Hover | null>(null)

  useEffect(() => {
    const start = (event: globalThis.DragEvent) => {
      const types = event.dataTransfer?.types ?? []
      const pane = types.includes(PANE_DRAG_TYPE)
        ? ((event.target as Element).closest<HTMLElement>('[data-workspace-split-pane]')?.dataset
            .workspaceSplitPane ?? null)
        : null

      if (!pane && !types.includes(SESSION_DRAG_TYPE)) return
      // Readable only now: the row's own handler has run, and a dragover cannot read it.
      const raw = event.dataTransfer?.getData(SESSION_DRAG_TYPE)
      const seed = raw ? (JSON.parse(raw) as DragSeed) : null

      // Chromium cancels a drag whose source is covered during dragstart.
      setTimeout(() => setDrag({ pane, seed }))
    }
    const end = () => {
      setDrag(null)
      setHover(null)
      onPreview(null)
    }

    window.addEventListener('dragstart', start)
    window.addEventListener('dragend', end)
    window.addEventListener('drop', end)

    return () => {
      window.removeEventListener('dragstart', start)
      window.removeEventListener('dragend', end)
      window.removeEventListener('drop', end)
    }
  }, [onPreview])

  if (!drag) return null

  const target = (event: DragEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const x = ((event.clientX - box.left) / box.width) * 100
    const y = ((event.clientY - box.top) / box.height) * 100
    const rect = rects.find(
      (r) => x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height,
    )

    if (!rect) return null
    const zone = dropZone((x - rect.left) / rect.width, (y - rect.top) / rect.height)
    const panes = rects.map((r) => r.id)
    const decision = dropDecision(drag, panes, stores, rect.id, zone)

    if (!decision) return null
    const text =
      decision.kind === 'swap' ? swapText(stores.get(decision.pane), stores.get(rect.id)) : null

    return { rect, zone, decision, text }
  }
  const drop = ({ rect, zone, decision }: Hover) => {
    if ('pane' in decision) place(rect.id, decision.pane, zone)
    else if (zone !== 'center') split(zone, rect.id, decision.seed)
    else {
      const { sessionId, teamId } = decision.seed

      stores.get(rect.id)?.actions.selectSession(sessionId, { teamId })
      place(rect.id, rect.id, zone)
    }
  }

  const moving = hover && 'pane' in hover.decision ? hover.decision.pane : drag.pane
  // Where the moved pane, or the chat's new pane, sits in the previewed layout.
  const landing = hover ? placed.get(moving ?? PREVIEW_PANE) : undefined

  return (
    <div
      role="status"
      className="absolute inset-0 z-50"
      onDragOver={(event) => {
        const next = target(event)

        if (next) event.preventDefault()
        event.dataTransfer.dropEffect = next ? 'move' : 'none'
        setHover((previous) => (sameHover(previous, next) ? previous : next))
        const pane = next && 'pane' in next.decision ? next.decision.pane : null

        onPreview((previous) =>
          previous?.target === next?.rect.id &&
          previous?.zone === next?.zone &&
          previous?.pane === pane
            ? previous
            : next && { target: next.rect.id, zone: next.zone, pane },
        )
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
        setHover(null)
        onPreview(null)
      }}
      onDrop={(event) => {
        const next = target(event)

        event.preventDefault()
        if (next) drop(next)
      }}
    >
      {moving && <SourceVeil rect={placed.get(moving)} />}
      {hover && landing && <LandingHint rect={landing} hover={hover} />}
      {hover && !landing && <ZoneHint hover={hover} />}
    </div>
  )
}

type Hover = { rect: PaneRect; zone: DropZone; decision: DropDecision; text: string | null }

function sameHover(a: Hover | null, b: Hover | null) {
  return (
    a?.rect.id === b?.rect.id &&
    a?.zone === b?.zone &&
    a?.decision.kind === b?.decision.kind &&
    a?.text === b?.text
  )
}

const EDGE_HINTS = {
  left: { Icon: PanelLeft, text: t('Split left') },
  right: { Icon: PanelRight, text: t('Split right') },
  top: { Icon: PanelTop, text: t('Split up') },
  bottom: { Icon: PanelBottom, text: t('Split down') },
}

function hintFor({ zone, decision, text }: Hover) {
  if (zone !== 'center') return EDGE_HINTS[zone]

  return decision.kind === 'swap'
    ? { Icon: ArrowLeftRight, text: text ?? '' }
    : { Icon: SquareArrowDown, text: t('Open here') }
}

function HintLabel({ hover }: { hover: Hover }) {
  const { Icon, text: label } = hintFor(hover)
  const { text } = hover

  return (
    <span
      className={clsx(
        'flex max-w-full items-center gap-1.5 border border-line-control bg-elevated/95 px-3 py-1.5 text-[11px] font-medium text-main shadow-lg',
        // A sentence with names keeps their case and wraps inside a narrow pane.
        text ? 'rounded-lg leading-4' : 'rounded-full uppercase tracking-[0.08em]',
      )}
    >
      <Icon aria-hidden className="h-3.5 w-3.5 flex-shrink-0 text-secondary" strokeWidth={1.8} />
      <span className="min-w-0 break-words">{label}</span>
    </span>
  )
}

/** Outlines the spot the other panes made room for, where letting go will land. */
function LandingHint({ rect, hover }: { rect: PaneRect; hover: Hover }) {
  return (
    <div
      className={clsx(
        'pointer-events-none absolute m-2 flex items-center justify-center overflow-hidden rounded-lg border-2 border-dashed border-action-primary/70 bg-state-selected px-2 transition-all motion-reduce:transition-none',
        GLIDE,
      )}
      style={zoneStyle(rect, 'center')}
    >
      <HintLabel hover={hover} />
    </div>
  )
}

/** Blurs where the dragged pane would land, and labels what letting go will do there. */
function ZoneHint({ hover }: { hover: Hover }) {
  const { rect, zone } = hover

  return (
    <>
      <div
        className="pointer-events-none absolute bg-state-selected backdrop-blur-[3px] transition-all duration-150 motion-reduce:transition-none"
        style={zoneStyle(rect, zone)}
      />
      <div
        className={clsx(
          'pointer-events-none absolute flex items-center justify-center overflow-hidden rounded-lg border border-action-primary/70 bg-state-selected px-2 transition-all duration-150 ease-out motion-reduce:transition-none',
          zone === 'center' ? 'm-2' : 'm-1.5',
        )}
        style={zoneStyle(rect, zone)}
      >
        <HintLabel hover={hover} />
      </div>
    </>
  )
}

/** The dragged pane steps back, following it to where it would land. */
function SourceVeil({ rect }: { rect?: PaneRect }) {
  if (!rect) return null

  return (
    <div
      className={clsx(
        'pointer-events-none absolute bg-state-selected transition-all motion-reduce:transition-none',
        GLIDE,
      )}
      style={zoneStyle(rect, 'center')}
    />
  )
}

function zoneStyle({ left, top, width, height }: PaneRect, zone: DropZone) {
  const box = {
    left: { left, top, width: width / 2, height },
    right: { left: left + width / 2, top, width: width / 2, height },
    top: { left, top, width, height: height / 2 },
    bottom: { left, top: top + height / 2, width, height: height / 2 },
    center: { left, top, width, height },
  }[zone]

  return {
    left: `${String(box.left)}%`,
    top: `${String(box.top)}%`,
    width: `${String(box.width)}%`,
    height: `${String(box.height)}%`,
  }
}
