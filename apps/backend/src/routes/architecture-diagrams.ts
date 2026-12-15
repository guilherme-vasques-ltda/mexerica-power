import { Hono } from 'hono'
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { applyDiagramOps, createSchema, opsSchema, updateSchema } from '@/lib/diagram-ops'
import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { zv } from '@/lib/validate'
import { requireTeamRole } from '@/middleware/auth'
import { architectureDiagrams } from '@/models'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { ArchitectureDiagram } from '@/models'

export const architectureDiagramsRoutes = new Hono<{ Variables: TeamAuthVariables }>()

const capabilities = { mapOps: true, conditionalPut: true }
const putSchema = z.union([updateSchema, updateSchema.omit({ updatedAt: true })])

function serializeDiagram(doc: ArchitectureDiagram) {
  return {
    id: doc._id.toHexString(),
    teamId: doc.teamId.toHexString(),
    name: doc.name,
    nodes: doc.nodes,
    views: doc.views,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    capabilities,
  }
}

architectureDiagramsRoutes.get('/', async (c) => {
  const teamId = parseObjectId(c.get('teamId'), 'teamId')
  const docs = await architectureDiagrams().find({ teamId }).sort({ updatedAt: -1 }).toArray()

  return c.json({
    capabilities,
    diagrams: docs.map((doc) => ({
      id: doc._id.toHexString(),
      name: doc.name,
      nodeCount: doc.nodes.length,
      viewCount: doc.views.length,
      updatedAt: doc.updatedAt.toISOString(),
    })),
  })
})

architectureDiagramsRoutes.post(
  '/',
  requireTeamRole('ADMINISTRATOR', 'EDITOR'),
  zv('json', createSchema),
  async (c) => {
    const { name, nodes, views } = c.req.valid('json')
    const teamId = parseObjectId(c.get('teamId'), 'teamId')
    const now = new Date()
    const doc: ArchitectureDiagram = {
      _id: new ObjectId(),
      teamId,
      name,
      nodes: (nodes ?? []) as ArchitectureDiagram['nodes'],
      views: (views as ArchitectureDiagram['views'] | undefined) ?? [
        { id: new ObjectId().toHexString(), name: 'Structure', edges: [] },
      ],
      createdAt: now,
      updatedAt: now,
    }

    await architectureDiagrams().insertOne(doc)

    return c.json(serializeDiagram(doc), 201)
  },
)

architectureDiagramsRoutes.get('/:diagramId', async (c) => {
  const teamId = parseObjectId(c.get('teamId'), 'teamId')
  const diagramId = parseObjectId(c.req.param('diagramId'), 'diagramId')
  const doc = await architectureDiagrams().findOne({ _id: diagramId, teamId })

  if (!doc) {
    throw new AppError(404, 'diagram_not_found', `Diagram ${c.req.param('diagramId')} not found`)
  }

  return c.json(serializeDiagram(doc))
})

architectureDiagramsRoutes.get('/:diagramId/stamp', async (c) => {
  const teamId = parseObjectId(c.get('teamId'), 'teamId')
  const _id = parseObjectId(c.req.param('diagramId'), 'diagramId')
  const doc = await architectureDiagrams().findOne(
    { _id, teamId },
    { projection: { updatedAt: 1 } },
  )

  if (!doc) throw new AppError(404, 'diagram_not_found', 'Map not found')

  return c.json({ updatedAt: doc.updatedAt.toISOString() })
})

type Contents = Pick<ArchitectureDiagram, 'name' | 'nodes' | 'views'>

async function saveMap(
  team: string,
  id: string,
  stamp: string | undefined,
  edit: (doc: ArchitectureDiagram) => Partial<Contents>,
) {
  const key = { _id: parseObjectId(id, 'diagramId'), teamId: parseObjectId(team, 'teamId') }
  const doc = await architectureDiagrams().findOne(key)

  if (!doc) throw new AppError(404, 'diagram_not_found', 'Map not found')
  if (stamp === undefined) {
    throw new AppError(
      428,
      'diagram_revision_required',
      'Update the app to edit this map. Changes were not saved.',
    )
  }
  const conflict = new AppError(
    409,
    'diagram_conflict',
    'Map changed. Read the latest version before editing.',
  )

  if (doc.updatedAt.getTime() !== Date.parse(stamp)) throw conflict
  const updatedAt = new Date(Math.max(Date.now(), doc.updatedAt.getTime() + 1))
  const saved = await architectureDiagrams().findOneAndUpdate(
    { ...key, updatedAt: doc.updatedAt },
    { $set: { ...edit(doc), updatedAt } },
    { returnDocument: 'after' },
  )

  if (!saved) throw conflict

  return serializeDiagram(saved)
}

architectureDiagramsRoutes.put(
  '/:diagramId',
  requireTeamRole('ADMINISTRATOR', 'EDITOR'),
  zv('json', putSchema),
  async (c) => {
    const patch = c.req.valid('json')
    const { updatedAt, ...contents } = { updatedAt: undefined, ...patch }

    return c.json(
      await saveMap(
        c.get('teamId'),
        c.req.param('diagramId'),
        updatedAt,
        () => contents as Partial<Contents>,
      ),
    )
  },
)

architectureDiagramsRoutes.post(
  '/:diagramId/ops',
  requireTeamRole('ADMINISTRATOR', 'EDITOR'),
  zv('json', opsSchema),
  async (c) => {
    const { updatedAt, ops } = c.req.valid('json')

    return c.json(
      await saveMap(c.get('teamId'), c.req.param('diagramId'), updatedAt, (doc) =>
        applyDiagramOps(doc, ops),
      ),
    )
  },
)

architectureDiagramsRoutes.delete(
  '/:diagramId',
  requireTeamRole('ADMINISTRATOR', 'EDITOR'),
  async (c) => {
    const teamId = parseObjectId(c.get('teamId'), 'teamId')
    const diagramId = parseObjectId(c.req.param('diagramId'), 'diagramId')
    const result = await architectureDiagrams().deleteOne({ _id: diagramId, teamId })

    if (result.deletedCount === 0) {
      throw new AppError(404, 'diagram_not_found', `Diagram ${c.req.param('diagramId')} not found`)
    }

    return c.body(null, 204)
  },
)
