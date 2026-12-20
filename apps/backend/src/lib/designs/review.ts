// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BSON, ObjectId } from 'mongodb'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { parseObjectId } from '@/lib/objectid'
import { architectureDiagrams, designs } from '@/models'

import { screenVersions } from './screenVersion'

import type { Design, LinkedStep, ScreenReview } from '@/models'

const idSchema = z.string().min(1).max(64)

export const reviewSchema = z
  .object({
    updatedAt: z.string().datetime(),
    reviewId: z.string().length(24).nullable(),
    pageId: idSchema,
    frameId: idSchema,
    action: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('comment'), text: z.string().trim().min(1).max(1000) }).strict(),
      z
        .object({
          kind: z.literal('link'),
          mapId: idSchema,
          viewId: idSchema,
          nodeId: idSchema,
          mapVersion: z.string().datetime(),
        })
        .strict(),
      z.object({ kind: z.literal('unlink') }).strict(),
      z.object({ kind: z.literal('approve') }).strict(),
      z.object({ kind: z.literal('check') }).strict(),
    ]),
  })
  .strict()

type Request = z.infer<typeof reviewSchema>
type Target = Pick<LinkedStep, 'mapId' | 'nodeId' | 'viewId'>

function conflict(): never {
  throw new AppError(
    409,
    'review_conflict',
    'The screen or its review changed. Review the current version.',
  )
}

// Positions, styles and unrelated steps do not change what the team agreed.
async function readStep(teamId: ObjectId, target: Target, mapVersion?: string) {
  const { mapId, viewId, nodeId } = target
  const map = await architectureDiagrams().findOne({ _id: parseObjectId(mapId, 'mapId'), teamId })
  const view = map?.views.find((v) => v.id === viewId)
  const node = map?.nodes.find((n) => n.id === nodeId)

  if (!map || !view || !node || node.size || view.nodeStyles?.[nodeId]?.hidden)
    throw new AppError(404, 'step_not_found', 'Step not found')
  if (mapVersion && map.updatedAt.toISOString() !== mapVersion) conflict()
  const names = new Map(map.nodes.map((n) => [n.id, n.label]))
  const paths = view.edges
    .filter((e) => e.source === nodeId && !view.nodeStyles?.[e.target]?.hidden)
    .map((e) => [e.label ?? '', e.target, names.get(e.target) ?? ''])

  return { mapId, viewId, nodeId, label: node.label, owner: node.owner ?? '', paths }
}

export function linkedScreens(doc: Design) {
  return (doc.reviews ?? []).flatMap(({ pageId, frameId, step }) => {
    if (!step) return []
    const frame = doc.pages.find((p) => p.id === pageId)?.objects.find((o) => o.id === frameId)

    return frame?.type === 'frame' ? [{ pageId, frameId, step, title: frame.title }] : []
  })
}

// Store decisions outside editable pages. A PUT, canvas op or imported HTML
// cannot supply an approver or copy an approval to a duplicate screen.
export async function reviewScreen(
  teamId: ObjectId,
  designId: ObjectId,
  author: string,
  input: Request,
): Promise<Design> {
  const { pageId, frameId, action, updatedAt: version, reviewId } = input
  const doc = await designs().findOne({ _id: designId, teamId })

  if (!doc) throw new AppError(404, 'design_not_found', 'Design not found')
  if (doc.updatedAt.toISOString() !== version || (doc.reviewId ?? null) !== reviewId) conflict()
  const pages = doc.pages.filter((p) => p.id === pageId)
  const matches = pages[0]?.objects.filter((o) => o.id === frameId) ?? []
  const frame = matches[0]

  if (pages.length !== 1 || matches.length !== 1 || frame?.type !== 'frame') conflict()
  const same = (r: ScreenReview) => r.pageId === pageId && r.frameId === frameId
  const review: ScreenReview = { ...(doc.reviews?.find(same) ?? { pageId, frameId, comments: [] }) }
  const at = new Date().toISOString()
  const nextId = new ObjectId().toHexString()

  switch (action.kind) {
    case 'comment':
      review.comments = [...review.comments, { author, at, version, text: action.text }]
      break
    case 'link':
      review.step = await readStep(teamId, action, action.mapVersion)
      review.bindingId = nextId
      break
    case 'unlink':
      delete review.step
      review.bindingId = nextId
      break
    case 'approve':
    case 'check': {
      const bindingId = review.bindingId ?? null

      if (review.step) {
        const current = await readStep(teamId, review.step)

        if (
          current.label !== review.step.label ||
          current.owner !== review.step.owner ||
          JSON.stringify(current.paths) !== JSON.stringify(review.step.paths)
        )
          conflict()
      }
      const page = pages[0]

      if (!page) conflict()
      const signature = screenVersions(page)(frameId)

      if (!signature) conflict()
      const current =
        review.approved?.signature === signature && review.approved.bindingId === bindingId

      if (action.kind === 'check' && !current) conflict()
      if (current) return doc
      const names = new Map(
        page.objects.filter((o) => o.type === 'frame').map((o) => [o.id, o.title]),
      )
      const paths = page.links
        .filter((l) => l.source === frameId)
        .map((l) => ({
          target: l.target,
          title: names.get(l.target) ?? l.target,
          label: l.label ?? '',
        }))

      if (review.approved) {
        review.history = [...(review.history ?? []), review.approved]
      }
      // A data-goto can refer to any frame by id or title even without a
      // drawn arrow. Keep its original lookup table for the inert UI parser.
      const destinations = /data-goto/i.test(frame.html)
        ? Array.from(names, ([id, title]) => ({ id, title }))
        : undefined

      review.approved = {
        destinations,
        signature,
        id: nextId,
        author,
        at,
        version,
        bindingId,
        frame,
        paths,
        step: review.step,
      }

      break
    }
  }

  const reviews = [...(doc.reviews ?? []).filter((r) => !same(r)), review].map((r) =>
    r.history ? { ...r, history: [...r.history] } : r,
  )

  fitReviews(doc, reviews, nextId)

  const saved = await designs().findOneAndUpdate(
    { _id: designId, teamId, updatedAt: doc.updatedAt, reviewId },
    { $set: { reviews, reviewId: nextId } },
    { returnDocument: 'after' },
  )

  return saved ?? conflict()
}

function fitReviews(doc: Design, reviews: ScreenReview[], nextId: string) {
  // Evict the oldest historical snapshots first. Never evict comments or
  // substitute a newer approval for a link to a previous decision.
  let size = BSON.calculateObjectSize({ reviews })

  if (size > 2 * 1024 * 1024) {
    const snapshots = reviews.flatMap((r) => (r.history ?? []).map((s) => ({ r, s })))

    snapshots.sort((a, b) => a.s.at.localeCompare(b.s.at))
    for (const { r, s } of snapshots) {
      r.history?.shift()
      size -= BSON.calculateObjectSize(s)
      if (size <= 2 * 1024 * 1024) break
    }
  }

  // Cap the embedded snapshots independently of the 12 MiB HTML budget.
  if (
    BSON.calculateObjectSize({ reviews }) > 2 * 1024 * 1024 ||
    BSON.calculateObjectSize({ ...doc, reviews, reviewId: nextId }) > 15 * 1024 * 1024
  )
    throw new AppError(413, 'review_too_large', 'This design has reached its review storage limit')
}
