// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'

import { designsRoutes, serializeDesign, summarizeDesign } from './designs'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { ArchitectureDiagram, Design } from '@/models'

const teamId = new ObjectId()
const _id = new ObjectId()
const updatedAt = new Date('2026-01-01T10:00:00Z')
const frame = {
  id: 'f',
  type: 'frame' as const,
  title: 'Checkout',
  x: 0,
  y: 0,
  width: 320,
  height: 640,
  html: '<button>Confirm</button>',
}
let doc: Design
let map: ArchitectureDiagram

beforeEach(() => {
  doc = {
    teamId,
    _id,
    updatedAt,
    createdAt: updatedAt,
    createdBy: 'sam',
    name: 'Pickup',
    pages: [{ id: 'p', name: 'Page', objects: [frame], links: [] }],
  }
  map = {
    teamId,
    _id: new ObjectId(),
    updatedAt,
    createdAt: updatedAt,
    name: 'Order',
    nodes: [{ id: 'one', label: 'Pack', owner: 'Sam', position: { x: 1, y: 2 } }],
    views: [{ id: 'flow', name: 'Overview', edges: [] }],
  }
})

type Lookup = { _id: ObjectId; teamId: ObjectId; updatedAt?: Date; reviewId?: string | null }
const matches = (q: Lookup, item: Design | ArchitectureDiagram) =>
  q.teamId.equals(item.teamId) && q._id.equals(item._id)

useDb({
  db: () => ({
    collection: (name: string) => ({
      countDocuments: (q: Lookup) => Number(matches(q, doc)),
      findOne: (q: Lookup) => {
        const item = name === 'architecture_diagrams' ? map : doc

        return matches(q, item) ? item : null
      },
      findOneAndUpdate: (q: Lookup, change: { $set: Partial<Design> }) => {
        if (!matches(q, doc) || q.updatedAt?.getTime() !== doc.updatedAt.getTime()) return null
        if ('reviewId' in q && q.reviewId !== (doc.reviewId ?? null)) return null
        doc = { ...doc, ...change.$set }

        return doc
      },
    }),
  }),
})

const app = new Hono<{ Variables: TeamAuthVariables }>()

app.onError(errorHandler)
app.use('*', async (c, next) => {
  c.set('teamId', c.req.header('team') ?? teamId.toHexString())
  c.set('userId', 'lee')
  if (!c.req.header('viewer')) c.set('teamRole', 'EDITOR')
  if (c.req.header('bot')) c.set('agentRun', true)
  else c.set('sessionId', 'session')
  await next()
})
app.route('/', designsRoutes)
const path = `/${_id.toHexString()}`

function review(action: object, headers: Record<string, string> = {}, override: object = {}) {
  return app.request(`${path}/review`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({
      pageId: 'p',
      frameId: 'f',
      updatedAt: doc.updatedAt,
      reviewId: doc.reviewId ?? null,
      action,
      ...override,
    }),
  })
}

const approve = { kind: 'approve' }
const check = { kind: 'check' }
const link = () => ({
  kind: 'link',
  mapId: map._id.toHexString(),
  mapVersion: map.updatedAt,
  nodeId: 'one',
  viewId: 'flow',
})

test('only signed-in editors can review an existing screen on their team', async () => {
  expect((await review(approve, { viewer: '1' })).status).toBe(403)
  expect((await review(approve, { bot: '1' })).status).toBe(403)
  expect((await review(approve, { team: new ObjectId().toHexString() })).status).toBe(404)
  expect((await review(approve, {}, { pageId: 'other' })).status).toBe(409)
  expect((await review({ ...approve, author: 'sam' })).status).toBe(400)
  expect((await review({ kind: 'comment', text: '  ' })).status).toBe(400)
  expect(doc.reviews).toBeUndefined()
})

test('concurrent reviewers cannot overwrite one another or approve a stale version', async () => {
  const responses = await Promise.all([
    review({ kind: 'comment', text: 'Check date' }),
    review({ kind: 'comment', text: 'Check pickup' }),
  ])

  expect(responses.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409])
  expect(doc.reviews?.[0]?.comments).toHaveLength(1)
  expect(doc.reviews?.[0]?.comments[0]?.author).toBe('lee')
  expect((await review(approve, {}, { reviewId: null })).status).toBe(409)
  expect((await review(approve)).status).toBe(200)
  expect((await review(check)).status).toBe(200)
  const approved = doc.reviews?.[0]?.approved

  expect(approved?.author).toBe('lee')
  expect(approved?.version).toBe(updatedAt.toISOString())
  const edited = await app.request(`${path}/ops`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      ops: [{ op: 'upsertObjects', pageId: 'p', objects: [{ ...frame, html: 'Changed' }] }],
    }),
  })

  expect(edited.status).toBe(200)
  expect(doc.reviews?.[0]?.approved?.frame.html).toBe(frame.html)
  expect((await review(approve, {}, { updatedAt })).status).toBe(409)
  expect((await review(check)).status).toBe(409)
  expect((await review(approve)).status).toBe(200)
  expect(doc.reviews?.[0]?.approved?.frame.html).toBe('Changed')
  expect(doc.reviews?.[0]?.history?.[0]?.id).toBe(approved?.id)
  expect(doc.reviews?.[0]?.approved?.id).not.toBe(approved?.id)
  expect((await review(approve)).status).toBe(200)
  expect(doc.reviews?.[0]?.history).toHaveLength(1)
})

test('a change of owner or path requires a fresh review but moving a step does not', async () => {
  expect((await review({ ...link(), mapId: new ObjectId().toHexString() })).status).toBe(404)
  expect((await review({ ...link(), mapVersion: new Date() })).status).toBe(409)
  expect((await review(link())).status).toBe(200)
  expect(summarizeDesign(doc).linkedScreens[0]?.step.label).toBe('Pack')
  expect((await review(approve)).status).toBe(200)
  map.nodes[0]!.position.x += 50
  expect((await review(check)).status).toBe(200)
  map.nodes[0]!.owner = 'Alex'
  expect((await review(check)).status).toBe(409)
  expect((await review(approve)).status).toBe(409)
  expect((await review(link())).status).toBe(200)
  expect((await review(check)).status).toBe(409)
  expect((await review(approve)).status).toBe(200)
  expect(doc.reviews?.[0]?.history?.[0]?.step?.owner).toBe('Sam')
  expect(doc.reviews?.[0]?.approved?.step?.owner).toBe('Alex')
  map.views[0]!.edges.push({ id: 'loop', source: 'one', target: 'one', label: 'Retry' })
  expect((await review(check)).status).toBe(409)
  expect((await review({ kind: 'unlink' })).status).toBe(200)
  expect(summarizeDesign(doc).linkedScreens).toEqual([])
  expect((await review(check)).status).toBe(409)
})

test('two editors saving the same version keep one change and the approved buttons and paths', async () => {
  const page = doc.pages[0]!

  page.objects[0] = { ...frame, html: '<button data-goto="Done">Continue</button>' }
  page.objects.push({ ...frame, id: 'next', title: 'Done' })
  page.links.push({ id: 'go', source: 'f', target: 'next', label: 'Confirm' })
  expect((await review(approve)).status).toBe(200)
  const replace = (html: string) =>
    app.request(path, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        updatedAt,
        pages: [{ ...page, objects: [{ ...frame, html }], links: [] }],
      }),
    })
  const results = await Promise.all([replace('Change time'), replace('Continue')])

  expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409])
  expect(doc.pages[0]!.links).toEqual([])
  expect(doc.reviews?.[0]?.approved?.frame.html).toContain('data-goto="Done"')
  expect(doc.reviews?.[0]?.approved?.destinations).toContainEqual({ id: 'next', title: 'Done' })
  expect(doc.reviews?.[0]?.approved?.paths).toEqual([
    { target: 'next', label: 'Confirm', title: 'Done' },
  ])
  expect((await review(check)).status).toBe(409)
})

test('only changes to the screen or its destinations invalidate the decision', async () => {
  const page = doc.pages[0]!
  const origin = { ...frame, html: '<button data-goto="Receipt">Pay</button>' }
  const target = { ...frame, id: 'finish', title: 'Receipt' }

  page.objects = [origin, target, { ...frame, id: 'other' }]
  expect((await review(approve)).status).toBe(200)
  const approved = doc.reviews?.[0]?.approved

  doc.name = 'Pickup in store'
  doc.updatedAt = new Date(updatedAt.getTime() + 1)
  page.objects[0] = { ...origin, x: 92 }
  page.objects[2] = { ...frame, id: 'other', html: 'New copy' }
  expect((await review(check)).status).toBe(200)
  expect(serializeDesign(doc).reviews[0]).toMatchObject({ validFor: doc.updatedAt.toISOString() })
  expect(doc.reviews?.[0]?.approved?.id).toBe(approved?.id)
  page.objects[1] = { ...target, html: 'Changed receipt' }
  expect((await review(check)).status).toBe(409)
  expect(serializeDesign(doc).reviews[0]).not.toHaveProperty('validFor')
  page.objects[1] = target
  page.links.push({ id: 'back', source: 'f', target: 'other', label: 'Back' })
  expect((await review(check)).status).toBe(409)
})

test('visible button titles with ampersands do not link unrelated or removed objects', async () => {
  for (const name of ['R&D', 'R&amp;D', 'R&#38;D']) {
    const page = doc.pages[0]!
    const linked = { ...frame, id: 'finish', title: 'R&D' }

    page.objects = [
      {
        ...frame,
        html: `<button data-goto="${name}">Go</button><object data-goto="other"></object>`,
      },
      linked,
      { ...frame, id: 'other' },
    ]
    expect((await review(approve)).status).toBe(200)
    page.objects[2] = { ...frame, id: 'other', html: 'unrelated' }
    expect((await review(check)).status).toBe(200)
    page.objects[1] = { ...linked, html: 'changed' }
    expect((await review(check)).status).toBe(409)
  }
})
