import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { validateInputs } from '@/lib/file-transfer/service-shared'
import { zv } from '@/lib/validate'

import { reserveUploadTicket, resolveUploadTicket, uploadDecision } from './upload-contract'
import {
  createLabUpload,
  labReceipts,
  labTarget,
  persistLabObservation,
  scopedUpload,
} from './upload-lab-store'
import { labTicketClaim } from './upload-lab-window'

import type { UploadCall, UploadScope } from './upload-contract'
import type { Context } from 'hono'

const objectId = z.string().regex(/^[a-f0-9]{24}$/u)
const uuidV4 = z
  .string()
  .regex(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u)
const checksum = z.string().regex(/^[a-f0-9]{64}$/u)
const create = z.strictObject({
  uploadId: uuidV4,
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .refine((name) => !/[\\/\p{Cc}]/u.test(name)),
  length: z.number().int().positive(),
  sha256: checksum,
})
const use = z.strictObject({ uploadId: uuidV4, group: objectId, part: objectId })
const caps = { client: 1, server: 1, signedChecksum: true, verifiedRead: true }
const access = {
  member: true,
  conversation: true,
  accountActive: true,
  teamActive: true,
  signedIn: true,
}
const graceMs = 120_000

type Target = NonNullable<Awaited<ReturnType<typeof labTarget>>>
type Observation =
  { type: 'absent' | 'unverified' } | { type: 'present'; length: number; sha256: string }
type Lab = {
  authorize(c: Context, conversation: string): Promise<UploadScope | null>
  now(): number
  key: Buffer
  adapter: {
    id: 'simulated'
    bucket: string
    region: string
    sign(target: Target, options: { ticketUntil: number; ifNoneMatch: '*' }): Promise<unknown>
    observe(target: Target): Promise<Observation>
  }
}

const notFound = () => new AppError(404, 'not_found', 'Upload not found.')
const unsupported = () =>
  new AppError(503, 'upload_unavailable', 'Upload verification is unavailable.')

export function createUploadLabRoutes(deps: Lab) {
  if (deps.adapter.id !== 'simulated') throw unsupported()
  const app = new Hono()
  const { adapter } = deps

  async function gate(c: Context): Promise<UploadScope> {
    const conversation = c.req.param('conversation')

    if (c.req.header('X-Upload-Lab-Version') !== '1' || !uuidV4.safeParse(conversation).success)
      throw notFound()
    const scope = await deps.authorize(c, conversation!).catch(() => null)

    if (!scope || scope.conversation !== conversation || !objectId.safeParse(scope.team).success)
      throw notFound()

    return scope
  }

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })

  app.post('/:conversation/create', zv('json', create), async (c) => {
    const scope = await gate(c)
    const input = c.req.valid('json')

    try {
      validateInputs([{ fileName: input.fileName, size: input.length }])
    } catch (error) {
      if (error instanceof AppError)
        throw new AppError(error.status, error.code, 'Upload is outside the allowed limits.')
      throw unsupported()
    }
    const row = await createLabUpload(scope, input, deps.key, deps.now(), adapter)

    return c.json({ group: row.group, part: row.part }, 201)
  })

  async function read(c: Context, input: z.infer<typeof use>) {
    const scope = await gate(c)
    const filter = { ...scopedUpload(scope, input.uploadId), group: input.group, part: input.part }
    const row = await labReceipts().findOne(filter)

    if (!row || row.phase === 'cancelled') throw notFound()
    const call: UploadCall = {
      scope,
      key: input.uploadId,
      group: input.group,
      part: input.part,
      now: deps.now(),
      caps,
      access,
    }

    return { filter, row, call }
  }

  app.post('/:conversation/ticket', zv('json', use), async (c) => {
    const input = c.req.valid('json')
    const { row, call } = await read(c, input)
    const decision = uploadDecision(row, call)

    if (decision.status !== 'sign_once') return c.json(decision)
    const target = await labTarget(row)

    if (!target || target.bucket !== adapter.bucket || target.region !== adapter.region)
      throw notFound()
    const { row: checked, call: current } = await read(c, input)

    if (checked._id !== row._id) throw notFound()
    const claimed = await reserveUploadTicket(
      checked,
      current,
      labTicketClaim(row._id, current.scope, current.now),
    ).catch((error: unknown) => {
      if (error instanceof AppError && error.code === 'upload_window_limited')
        return 'limited' as const
      throw error
    })

    if (claimed === 'limited') return c.json({ status: 'limited' }, 429)
    if (!claimed?.ticketUntil) return c.json({ status: 'verify_only' })
    const renewed = await read(c, input)

    if (
      renewed.row.attempts !== claimed.attempts ||
      renewed.row.phase !== 'pending' ||
      renewed.row.ticketUntil !== claimed.ticketUntil ||
      renewed.call.now >= claimed.ticketUntil
    )
      throw notFound()
    const simulated = await adapter
      .sign(target, { ticketUntil: claimed.ticketUntil, ifNoneMatch: '*' })
      .catch(() => {
        throw unsupported()
      })
    const returned = await read(c, input)

    if (
      returned.row.ticketUntil !== claimed.ticketUntil ||
      returned.row.attempts !== claimed.attempts
    )
      throw notFound()

    return c.json({ status: 'reserved', ticketUntil: claimed.ticketUntil, ticket: simulated })
  })

  app.post('/:conversation/verify', zv('json', use), async (c) => {
    const input = c.req.valid('json')
    const { row, call } = await read(c, input)
    const current = uploadDecision(row, call)

    if (current.status !== 'verify_only' || row.ticketUntil === undefined)
      return c.json(current.status === 'sign_once' ? { status: 'pending' } : current)
    const target = await labTarget(row)

    if (!target || target.bucket !== adapter.bucket || target.region !== adapter.region)
      throw notFound()
    const startedAt = deps.now()
    const observed = await adapter.observe(target).catch(() => ({ type: 'unverified' as const }))
    const rechecked = await read(c, input)

    if (observed.type === 'absent' && startedAt < row.ticketUntil + graceMs)
      return c.json({ status: 'verify_only' })
    const next = resolveUploadTicket(row, rechecked.call, {
      ...observed,
      ticketAttempt: row.attempts,
      observedAt: startedAt,
    })

    if (!next || !(await persistLabObservation(row, next, rechecked.call.now)))
      return c.json(
        uploadDecision(rechecked.row, rechecked.call).status === 'confirmed'
          ? { status: 'confirmed', group: row.group, part: row.part }
          : { status: 'verify_only' },
      )

    return c.json(
      next.phase === 'confirmed'
        ? { status: 'confirmed', group: row.group, part: row.part }
        : { status: 'pending' },
    )
  })

  return app
}
