import { expect, test } from 'bun:test'

import { applyDiagramOps, opsSchema, updateSchema } from './diagram-ops'

const doc = {
  name: 'Sales',
  nodes: ['a', 'b'].map((id) => ({ id, label: id, position: { x: 0, y: 0 } })),
  views: [
    {
      id: 'v',
      name: 'Today',
      edges: [{ id: 'e', source: 'a', target: 'b' }],
      nodeStyles: { a: { hidden: true } },
    },
  ],
}

test('map writes require an explicit base revision', () => {
  expect(updateSchema.safeParse({ nodes: [] }).success).toBe(false)
  expect(opsSchema.safeParse({ ops: [{ type: 'deleteNodes', ids: ['a'] }] }).success).toBe(false)
  expect(updateSchema.safeParse({ views: [], updatedAt: new Date().toISOString() }).success).toBe(
    false,
  )
})
test('deleting a step removes its links and styles without changing the source', () => {
  const next = applyDiagramOps(doc, [{ type: 'deleteNodes', ids: ['a'] }])

  expect(next.views[0]?.edges).toEqual([])
  expect(next.views[0]?.nodeStyles).toEqual({})
  expect(doc.views[0]?.edges.length).toBe(1)
  expect(() => applyDiagramOps(doc, [{ type: 'deleteView', viewId: 'v' }])).toThrow()
})
test('editing one view leaves the other intact', () => {
  const next = applyDiagramOps(doc, [
    { type: 'upsertView', view: { id: 'w', name: 'Next', edges: [] } },
    { type: 'upsertEdges', viewId: 'w', edges: [{ id: 'e', source: 'b', target: 'a' }] },
    { type: 'setNodeStyle', viewId: 'w', nodeId: 'a', style: { color: 'red' } },
  ])

  expect(next.views[0]).toEqual(doc.views[0])
  expect(next.views[1]?.edges[0]?.target).toBe('a')
  expect(next.views[1]?.nodeStyles.a?.color).toBe('red')
})
