// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import type { ArchitectureDiagram, DiagramNode, DiagramView } from '@/models/diagrams'

// Optional fields use .nullish() (accept null AND undefined): the MongoDB driver
// can persist an absent (undefined) field as null, so agent-written data that
// round-trips back through the desktop's autosave arrives with explicit nulls.
const diagramNodeSchema = z.object({
  id: z.string(),
  label: z.string(),
  owner: z.string().max(80).nullish(),
  kind: z.string().nullish(),
  position: z.object({ x: z.number(), y: z.number() }),
  size: z.object({ width: z.number(), height: z.number() }).nullish(),
  url: z.string().nullish(),
})

const diagramEdgeSchema = z.object({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  label: z.string().nullish(),
  offset: z.number().nullish(),
})

const nodeStyleSchema = z.object({
  hidden: z.boolean().nullish(),
  color: z.string().nullish(),
})

const diagramViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  edges: z.array(diagramEdgeSchema),
  nodeStyles: z.record(z.string(), nodeStyleSchema).nullish(),
})

export const createSchema = z.object({
  name: z.string().trim().min(1).max(100),
  nodes: z.array(diagramNodeSchema).optional(),
  views: z.array(diagramViewSchema).min(1).optional(),
})

export const updateSchema = z
  .object({
    updatedAt: z.string().datetime(),
    name: z.string().trim().min(1).max(100).optional(),
    nodes: z.array(diagramNodeSchema).optional(),
    views: z.array(diagramViewSchema).min(1).optional(),
  })
  .strict()

const opSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('rename'), name: createSchema.shape.name }),
  z.object({ type: z.literal('upsertNodes'), nodes: z.array(diagramNodeSchema) }),
  z.object({ type: z.literal('deleteNodes'), ids: z.array(z.string()) }),
  z.object({ type: z.literal('upsertView'), view: diagramViewSchema }),
  z.object({ type: z.literal('deleteView'), viewId: z.string() }),
  z.object({
    type: z.literal('upsertEdges'),
    viewId: z.string(),
    edges: z.array(diagramEdgeSchema),
  }),
  z.object({ type: z.literal('deleteEdges'), viewId: z.string(), ids: z.array(z.string()) }),
  z.object({
    type: z.literal('setNodeStyle'),
    viewId: z.string(),
    nodeId: z.string(),
    style: nodeStyleSchema.nullable(),
  }),
])

export const opsSchema = z.object({
  updatedAt: z.string().datetime(),
  ops: z.array(opSchema).min(1).max(200),
})

function byId<T extends { id: string }>(values: T[]) {
  return new Map(values.map((value) => [value.id, value]))
}

export function applyDiagramOps(
  doc: Pick<ArchitectureDiagram, 'name' | 'nodes' | 'views'>,
  ops: z.infer<typeof opSchema>[],
) {
  let name = doc.name
  const nodes = byId(doc.nodes)
  const views = byId(doc.views)

  for (const op of ops) {
    if (op.type === 'rename') name = op.name
    else if (op.type === 'upsertNodes')
      for (const node of op.nodes) nodes.set(node.id, node as DiagramNode)
    else if (op.type === 'deleteNodes') for (const id of op.ids) nodes.delete(id)
    else if (op.type === 'upsertView') views.set(op.view.id, op.view as DiagramView)
    else if (op.type === 'deleteView') views.delete(op.viewId)
    else {
      const view = views.get(op.viewId)

      if (!view) throw new AppError(400, 'unknown_view', 'Unknown view')
      if (op.type === 'setNodeStyle') {
        const styles = new Map(Object.entries(view.nodeStyles ?? {}))

        if (op.style) styles.set(op.nodeId, op.style as { color?: string; hidden?: boolean })
        else styles.delete(op.nodeId)
        views.set(view.id, { ...view, nodeStyles: Object.fromEntries(styles) })
      } else {
        const edges = byId(view.edges)

        if (op.type === 'upsertEdges')
          for (const edge of op.edges) edges.set(edge.id, edge as DiagramView['edges'][number])
        else for (const id of op.ids) edges.delete(id)
        views.set(view.id, { ...view, edges: [...edges.values()] })
      }
    }
  }
  if (!views.size) throw new AppError(400, 'last_view', 'Keep at least one view')
  const cleaned = [...views.values()].map((view) => ({
    ...view,
    edges: view.edges.filter((edge) => nodes.has(edge.source) && nodes.has(edge.target)),
    nodeStyles: Object.fromEntries(
      Object.entries(view.nodeStyles ?? {}).filter(([id]) => nodes.has(id)),
    ),
  }))

  return { name, nodes: [...nodes.values()], views: cleaned }
}
