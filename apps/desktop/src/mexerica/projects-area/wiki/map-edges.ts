// The relation curves of the map: which pages connect and how they relate to the picked one.
import { RELATION_KINDS, relationsOf } from './book'

import type { WikiPage } from '../../../../shared/mexerica/project-wiki.ts'
import type { MapLayout, MapNode } from './map-layout'
import type { RelationKind } from './book'

export type MapEdge = { key: string; a: MapNode; b: MapNode; kind?: RelationKind }

export function mapEdges(
  layout: MapLayout,
  pages: WikiPage[],
  active: WikiPage,
): { edges: MapEdge[]; near: Set<string>; kinds: Record<string, RelationKind> } {
  const relations = relationsOf(pages, active)
  const kinds: Record<string, RelationKind> = {}

  for (const kind of RELATION_KINDS) for (const other of relations[kind]) kinds[other.id] = kind
  const near = new Set(Object.keys(kinds))
  const byId = new Map(layout.nodes.map((node) => [node.page.id, node]))
  const edges: MapEdge[] = []
  const seen = new Set<string>()

  for (const node of layout.nodes) {
    for (const otherId of [...node.page.depends, ...node.page.related]) {
      const other = byId.get(otherId)

      if (
        !other ||
        other === node ||
        other.page.id === node.page.parent ||
        node.page.id === other.page.parent
      )
        continue
      const key = [node.page.id, otherId].sort((a, b) => a.localeCompare(b)).join('|')

      if (seen.has(key)) continue
      seen.add(key)
      const kind =
        node.page.id === active.id
          ? kinds[other.page.id]
          : other.page.id === active.id
            ? kinds[node.page.id]
            : undefined

      edges.push({ key, a: node, b: other, kind })
    }
  }

  return { edges, near, kinds }
}

export function mapEdgePath(a: MapNode, b: MapNode, cx: number, cy: number) {
  const mixX = cx + ((a.px + b.px) / 2 - cx) * 0.28
  const mixY = cy + ((a.py + b.py) / 2 - cy) * 0.28

  return `M${a.px.toFixed(1)} ${a.py.toFixed(1)} Q${mixX.toFixed(1)} ${mixY.toFixed(1)} ${b.px.toFixed(1)} ${b.py.toFixed(1)}`
}
