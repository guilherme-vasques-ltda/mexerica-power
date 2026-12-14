import type { Diagram, MapEdit } from './schema.ts'

export function mapEdits(before: Diagram, after: Diagram): MapEdit[] {
  const ops: MapEdit[] = []

  if (before.name !== after.name) ops.push({ type: 'rename', name: after.name })
  const nodes = new Map(before.nodes.map((n) => [n.id, n]))
  const changed = after.nodes.filter((node) => {
    const old = nodes.get(node.id)

    nodes.delete(node.id)

    return old !== node
  })

  if (nodes.size) ops.push({ type: 'deleteNodes', ids: [...nodes.keys()] })
  if (changed.length) ops.push({ type: 'upsertNodes', nodes: changed })
  const views = new Map(before.views.map((v) => [v.id, v]))

  for (const view of after.views) {
    if (views.get(view.id) !== view) ops.push({ type: 'upsertView', view })
    views.delete(view.id)
  }
  for (const id of views.keys()) ops.push({ type: 'deleteView', viewId: id })

  return ops
}
