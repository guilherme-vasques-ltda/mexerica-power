// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { MarkerType } from '@xyflow/react'

import { NODE_TYPE_OF } from './flowTypes'
import { boxOf } from './helpers'

import type { DesignLink, DesignObject, DesignPage } from '../schema'
import type { Edge, Node } from '@xyflow/react'

// Sections lie under everything; ink and shapes over frames so an annotation
// drawn across a screen stays visible.
const Z_INDEX: Record<DesignObject['type'], number> = {
  section: 0,
  frame: 1,
  note: 2,
  text: 2,
  shape: 3,
  ink: 3,
}

// An untouched object keeps its node, so ReactFlow (and the iframe inside a
// frame node) is not re-rendered for a change elsewhere on the page.
const cache = new WeakMap<DesignObject, { selected: boolean; node: Node }>()

export function toFlowNode(o: DesignObject, selectedIds: ReadonlySet<string>): Node {
  const selected = selectedIds.has(o.id)
  const hit = cache.get(o)

  if (hit?.selected === selected) return hit.node
  const node = buildNode(o, selected)

  cache.set(o, { selected, node })

  return node
}

function buildNode(o: DesignObject, selected: boolean): Node {
  const box = boxOf(o)

  return {
    id: o.id,
    type: NODE_TYPE_OF[o.type],
    position: { x: box.x, y: box.y },
    selected,
    zIndex: Z_INDEX[o.type],
    style: {
      width: box.width,
      height: box.height,
      // A section's body lets clicks through to what sits inside it; only its
      // header (pointer-events: auto) selects and moves it.
      ...(o.type === 'section' ? { pointerEvents: 'none' as const } : {}),
    },
    data: { object: o },
  }
}

export function buildFlowNodes(page: DesignPage, selectedIds: ReadonlySet<string>): Node[] {
  return page.objects.map((o) => toFlowNode(o, selectedIds))
}

export function buildFlowEdges(
  page: DesignPage,
  onLabelChange?: (linkId: string, label: string) => void,
): Edge[] {
  const frames = new Map(page.objects.filter((o) => o.type === 'frame').map((o) => [o.id, o]))

  return page.links.map((link) => {
    const edge = toFlowEdge(link, onLabelChange)
    const from = frames.get(link.source)
    const to = frames.get(link.target)

    if (!from || !to) return edge
    const dx = to.x + to.width / 2 - from.x - from.width / 2
    const dy = to.y + to.height / 2 - from.y - from.height / 2

    if (Math.abs(dx) >= Math.abs(dy)) {
      return {
        ...edge,
        sourceHandle: dx >= 0 ? 'right' : 'left',
        targetHandle: dx >= 0 ? 'left' : 'right',
      }
    }

    return {
      ...edge,
      sourceHandle: dy >= 0 ? 'bottom' : 'top',
      targetHandle: dy >= 0 ? 'top' : 'bottom',
    }
  })
}

export function toFlowEdge(
  l: DesignLink,
  onLabelChange?: (linkId: string, label: string) => void,
): Edge {
  return {
    id: l.id,
    source: l.source,
    target: l.target,
    type: 'designLink',
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 16,
      height: 16,
      color: 'rgb(var(--color-text-primary))',
    },
    data: {
      label: l.label ?? '',
      onLabelChange: onLabelChange && ((label: string) => onLabelChange(l.id, label)),
    },
  }
}
