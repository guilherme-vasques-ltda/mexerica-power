import { randomBytes, randomUUID } from 'node:crypto'
import { z } from 'zod'

import { config } from '@/config'

import { json, parsed } from '../bot-storage/http'

import { actorFor, missing, permissions } from './access'
import { sourceOf } from './approved-source'
import { readComments, writeComment } from './comments'
import { fence, manager, readManaged, revision } from './review-access'
import { adjustment, decide } from './review-decisions'
import { conflict, documents, ensureIndexes, readContent } from './storage'

import type { Actor } from './access'
import type { ReviewAccess as Access } from './review-access'
import type { DocumentRow } from './storage'
import type { BotStorageContext } from '../bot-storage/files'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context, Hono } from 'hono'

type Env = { Variables: AuthVariables }
export type Invitation = {
  invitedAt?: string
  openedAt?: string
  id: string
  token: string
  version: number
  expiresAt: Date
  createdBy: string
}
const action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('invite'), version: z.number().int().positive() }).strict(),
  z.object({ action: z.literal('revoke'), id: z.string().uuid() }).strict(),
  z
    .object({ action: z.enum(['accept', 'decline', 'recover', 'prepared']), id: z.string().uuid() })
    .strict(),
])

const url = (token: string) =>
  `${(config.agent.publicBackendUrl ?? config.auth.publicBaseUrl).replace(/\/$/u, '')}/mexerica-storage/review/${token}`

async function invite(actor: Actor, row: DocumentRow, version: number) {
  if (
    row.head.version !== version ||
    row.comments.length >= 500 ||
    (row.review && row.review.expiresAt > new Date())
  )
    return conflict()
  await ensureIndexes()
  const review = {
    invitedAt: new Date().toISOString(),
    id: randomUUID(),
    token: randomBytes(32).toString('base64url'),
    version,
    createdBy: actor.userId,
    expiresAt: new Date(Date.now() + 7 * 86400000),
  }
  // The revision the guest sees must survive coalescing of automatic drafts.
  const saved = await documents().updateOne(fence(row), {
    $set: { review },
    $unset: { 'head.automaticSince': '' },
    $inc: { sequence: 1 },
  })

  if (!saved.matchedCount) return conflict()

  return { ok: true }
}

async function pending({ ctx, actor }: Access, includeAccepted: boolean) {
  const items = []
  const may = permissions(actor)
  const rows = documents().find({
    teamId: actor.teamId,
    archived: false,
    scope: { $ne: 'bot' },
    ...(includeAccepted
      ? {
          $or: [
            { 'comments.external': 'pending' },
            {
              comments: {
                $elemMatch: {
                  external: 'accepted',
                  'adjustment.ownerId': actor.userId,
                  'adjustment.prepared': { $ne: true },
                },
              },
            },
          ],
        }
      : { 'comments.external': 'pending' }),
  })

  for await (const row of rows) {
    if (!(await may(row))?.canManage) continue
    const messages = await readComments(
      ctx,
      row.teamId,
      row.comments.filter(
        (c) =>
          c.external === 'pending' ||
          (includeAccepted &&
            c.external === 'accepted' &&
            c.adjustment?.ownerId === actor.userId &&
            !c.adjustment.prepared),
      ),
    )

    await manager(actor, row)
    if (!(await documents().findOne(fence(row), { projection: { _id: 1 } }))) continue
    for (const message of messages) {
      const rev = revision(row, message.version)
      const stored = row.comments.find((c) => c.id === message.id)

      if (stored?.external === 'accepted' && (!rev || !message.text)) continue

      items.push({
        id: message.id,
        documentId: row._id,
        invitedAt: stored?.invitedAt,
        openedAt: stored?.openedAt,
        source: await sourceOf(actor, row, rev),
        title: rev?.title ?? row.head.title,
        version: message.version,
        current: row.head.version,
        createdAt: message.createdAt,
        text: message.text,
        unavailable: !rev || !message.text,
        ...(stored?.external === 'accepted' && { accepted: true }),
      })
    }
  }

  return { items: items.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt)) }
}

export function registerReviews(
  app: Hono<Env>,
  base: string,
  enter: (c: Context<Env>) => Promise<Access>,
) {
  const path = `${base}/documents/:id/review`

  app.get(`${base}/reviews`, async (c) =>
    c.json(await pending(await enter(c), c.req.query('recover') === 'true')),
  )
  app.get(path, async (c) => {
    const { actor } = await enter(c)
    const row = await readManaged(actor, c.req.param('id') ?? '')
    const { review } = row

    return c.json({
      review:
        review && review.expiresAt > new Date()
          ? {
              id: review.id,
              source: await sourceOf(actor, row, revision(row, review.version)),
              invitedAt: review.invitedAt,
              openedAt: review.openedAt,
              version: review.version,
              expiresAt: review.expiresAt,
              url: url(review.token),
            }
          : null,
    })
  })
  app.post(path, async (c) => {
    const access = await enter(c)
    const body = parsed(action, await json(c))
    const row = await readManaged(access.actor, c.req.param('id') ?? '')

    if (body.action === 'invite') return c.json(await invite(access.actor, row, body.version))
    if (body.action === 'revoke') {
      const saved = await documents().updateOne(
        { ...fence(row), 'review.id': body.id },
        { $unset: { review: '' }, $inc: { sequence: 1 } },
      )

      if (!saved.matchedCount) return conflict()

      return c.json({ ok: true })
    }

    if (body.action === 'recover' || body.action === 'prepared')
      return c.json(await adjustment(access, row, body.id, body.action === 'prepared'))

    return c.json(
      await decide(
        access,
        row,
        body.id,
        body.action === 'accept',
        c.req.query('recover') === 'true',
      ),
    )
  })
}

// A bearer invitation is single-use. The manager's access, the revision and
// expiry are checked again after remote reads and on the attachment commit.
export async function guest(ctx: BotStorageContext, token: string, text?: string) {
  if (!/^[\w-]{43}$/u.test(token)) return missing()
  const match = { 'review.token': token, 'review.expiresAt': { $gt: new Date() }, archived: false }
  const row = await documents().findOne(match)
  const review = row?.review

  if (!row || !review) return missing()
  const rev = revision(row, review.version)

  if (!rev) return missing()
  const actor = await actorFor(row.teamId, review.createdBy)
  const { payer } = await manager(actor, row)
  const content = await readContent(ctx, row.teamId, rev)

  await manager(actor, row)
  if (
    !(await documents().findOne(
      { ...match, ...fence(row), 'review.expiresAt': { $gt: new Date() } },
      { projection: { _id: 1 } },
    ))
  )
    return missing()
  if (text) {
    if (row.comments.length >= 500) return conflict()
    row.sequence++
    delete row.review
    await writeComment(ctx, actor, payer, row, { version: review.version, text }, review)
  } else if (!review.openedAt) {
    // A successful GET is an access, not proof that a particular person read it.
    const opened = await documents().updateOne(
      { ...fence(row), ...match, 'review.expiresAt': { $gt: new Date() } },
      { $set: { 'review.openedAt': new Date().toISOString() }, $inc: { sequence: 1 } },
    )

    if (!opened.matchedCount) return missing()
  }

  return { title: rev.title, version: rev.version, content }
}
