// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A step a monthly ceiling keeps from running: it waits, it did not fail. It runs when the owner
// changes the ceiling, or starts it anyway; nothing else, Berga included, may pass the ceiling.
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { deliverCeilingWait } from './dispatch-deliver'
import { reasonOf, stepField } from './dispatch-deps'
import { activeDispatch, bergaRequests, requestView } from './dispatch-store'

import type { BergaRequestDoc, BergaScope, StoredStep } from './dispatch-store'

export type CeilingKind = 'unmeasured' | 'unread' | 'spent' | 'runs'
export type CeilingWait = { receipt: string; kind: CeilingKind }

const KINDS: Record<string, CeilingKind | undefined> = {
  spend_unmeasured: 'unmeasured',
  spend_unread: 'unread',
  spend_ceiling: 'spent',
  run_ceiling: 'runs',
}

function ceilingKind(error: unknown) {
  if (!(error instanceof AppError) || error.code !== 'berga_route_refused') return
  const { reason } = (error.details ?? {}) as { reason?: string }

  return reason ? KINDS[reason] : undefined
}

/** Whether `error` is a ceiling and the step now waits because of it. */
export async function holdAtCeiling(
  doc: BergaRequestDoc,
  step: StoredStep,
  error: unknown,
  inline = false,
): Promise<boolean> {
  const kind = ceilingKind(error)

  if (!kind) return false
  const field = (name: string) => stepField(step.index, name)
  const wait: CeilingWait = { receipt: randomUUID(), kind }
  const reason = reasonOf(error)
  const held = await bergaRequests().updateOne(
    {
      _id: doc._id,
      status: 'running',
      [field('status')]: step.startedAt ? 'running' : 'starting',
      ...(step.startedAt ? {} : { [field('startingAt')]: step.startingAt }),
    },
    {
      $set: {
        [field('status')]: 'waiting',
        [field('ceilingWait')]: wait,
        [field('reason')]: reason,
        updatedAt: new Date(),
      },
      $unset: { [field('ceilingOverride')]: '', [field('retriedAt')]: '' },
    },
  )

  if (held.modifiedCount && !inline)
    await deliverCeilingWait(doc, step, wait.receipt, reason).catch((cause: unknown) => {
      logError('berga.dispatch.ceiling_notice_failed', cause, { request_id: doc._id })
    })

  return true
}

/** Lets one held step go on; `override` records that the person passed the ceiling for this start. */
async function release(doc: BergaRequestDoc, step: StoredStep, override: boolean) {
  const field = (name: string) => stepField(step.index, name)
  const released = await bergaRequests().updateOne(
    {
      ...activeDispatch(doc),
      deadlineAt: { $gt: new Date() },
      [field('status')]: 'waiting',
      [field('ceilingWait.receipt')]: step.ceilingWait?.receipt,
    },
    {
      $set: {
        [field('status')]: step.startedAt ? 'running' : 'pending',
        ...(override ? { [field('ceilingOverride')]: step.startedAt ? 'retry' : 'start' } : {}),
        updatedAt: new Date(),
      },
      $unset: { [field('ceilingWait')]: '', [field('reason')]: '' },
    },
  )

  return released.modifiedCount > 0
}

async function goOn(id: string) {
  const { advance } = await import('./dispatch-run')

  await advance(id)
}

/** The person, never Berga, starts this one step over the ceiling. The receipt stops a second click. */
export async function startOverCeiling(
  scope: BergaScope,
  input: { requestId: string; index: number; receipt: string },
) {
  const doc = await bergaRequests().findOne({ _id: input.requestId, ...scope })
  const step = doc?.steps[input.index]

  if (!doc || !step) throw new AppError(404, 'berga_request_not_found', 'No such Berga request.')
  if (step.ceilingWait?.receipt !== input.receipt || !(await release(doc, step, true)))
    throw new AppError(409, 'berga_step_changed', 'This step changed. Check its current state.')
  await goOn(doc._id)

  return requestView((await bergaRequests().findOne({ _id: doc._id })) ?? doc)
}

/** The owner saved this Bot's rule: its held steps are measured again against the new ceiling. */
export async function recheckCeilings(scope: BergaScope, botId: string) {
  const docs = await bergaRequests()
    .find({
      ...scope,
      status: 'running',
      steps: { $elemMatch: { botId, status: 'waiting', ceilingWait: { $exists: true } } },
    })
    .toArray()

  for (const doc of docs) {
    const held = doc.steps.filter((step) => step.botId === botId && step.ceilingWait)
    const changed = await Promise.all(held.map((step) => release(doc, step, false)))

    if (changed.some(Boolean)) await goOn(doc._id)
  }
}
