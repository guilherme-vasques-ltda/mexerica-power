// What the correction routes do (MEP-2646), apart from Hono. Reading follows the project; reporting
// and suggesting a version are for whoever may comment; confirming and reopening are for whoever
// may change the deliverable, the same people who approve it. Only a person decides.
import { AppError } from '@/lib/errors'

import { canChangeDeliverable, canCreateDeliverable } from '../access'
import { deliverableCorrectionsOn } from '../availability'
import { mongoCommentStore } from '../comments/store'
import { forbidden, notFound, seen, sourceOf } from '../service'

import { CORRECTION_LIMITS, seenRevision } from './schema'
import {
  confirmCorrection,
  corrections,
  getCorrection,
  insertCorrection,
  listCorrections,
  openCorrections,
  reopenCorrection,
  suggestVersion,
} from './store'

import type { ProjectActor } from '../../service'
import type { DeliverableDoc } from '../schema'
import type { DeliverableBot, DeliverableDeps } from '../service'
import type { CorrectionDoc, CreateCorrection } from './schema'
import type { CorrectionTarget } from './store'

export type CorrectionPlace = { projectId: string; deliverableId: string }

const missing = () => new AppError(404, 'correction_not_found', 'Correction not found')
const changed = () =>
  new AppError(409, 'correction_changed', 'The correction changed elsewhere; refresh and retry')

async function open(deps: DeliverableDeps, actor: ProjectActor, place: CorrectionPlace) {
  const project = await seen(deps, actor, place.projectId)
  const doc = await deps.store.get(actor.teamId, place.projectId, place.deliverableId)

  if (!doc) throw notFound()

  return {
    doc,
    target: { teamId: actor.teamId, ...place },
    canReport: canCreateDeliverable(project, actor.userId, actor.role),
    canConfirm: canChangeDeliverable(project, doc, actor.userId, actor.role),
  }
}

const when = <T extends { at: Date }>(entry: T) => ({ ...entry, at: entry.at.toISOString() })

export const correctionView = (row: CorrectionDoc) => ({
  id: row._id,
  deliverableId: row.deliverableId,
  commentId: row.commentId ?? null,
  text: row.text,
  status: row.status,
  openedRevision: row.openedRevision,
  candidate: row.candidate ? when(row.candidate) : null,
  confirmation: row.confirmation ? when(row.confirmation) : null,
  history: row.history.map(when),
  sequence: row.sequence,
})

/** Counted over the project's deliverables outside the trash, whatever their date. */
export async function countOpen(deps: DeliverableDeps, actor: ProjectActor, projectId: string) {
  await seen(deps, actor, projectId)
  const rows = await deps.store.list(actor.teamId, projectId, {})

  return openCorrections(
    actor.teamId,
    projectId,
    rows.map((row) => row._id),
  )
}

export async function readCorrections(
  deps: DeliverableDeps,
  actor: ProjectActor,
  place: CorrectionPlace,
) {
  const { target, canReport, canConfirm } = await open(deps, actor, place)

  return { items: (await listCorrections(target)).map(correctionView), canReport, canConfirm }
}

export async function reportCorrection(
  deps: DeliverableDeps,
  actor: ProjectActor,
  place: CorrectionPlace,
  input: CreateCorrection,
) {
  const { doc, target, canReport } = await open(deps, actor, place)

  if (!canReport) throw forbidden()
  if ((await corrections().countDocuments(target)) >= CORRECTION_LIMITS.perDeliverable)
    throw new AppError(
      409,
      'deliverable_corrections_full',
      `A deliverable keeps up to ${String(CORRECTION_LIMITS.perDeliverable)} corrections`,
    )
  const problem =
    'commentId' in input
      ? { text: await commentText(target, input.commentId), commentId: input.commentId }
      : { text: input.text }
  const saved = await insertCorrection({
    _id: input.id,
    ...target,
    ...problem,
    status: 'open',
    openedRevision: doc.revision,
    history: [{ action: 'opened', revision: doc.revision, by: sourceOf(actor), at: deps.now() }],
    sequence: 1,
  })

  if (!saved) throw changed()

  return correctionView(saved)
}

async function commentText(target: CorrectionTarget, id: string) {
  const comment = await mongoCommentStore.get(target.teamId, target.projectId, id)

  if (comment?.deliverableId !== target.deliverableId)
    throw new AppError(404, 'comment_not_found', 'Comment not found')

  return comment.body.slice(0, CORRECTION_LIMITS.text)
}

/** The version must still be kept: nobody confirms a text they cannot open. */
async function kept(deps: DeliverableDeps, doc: DeliverableDoc, revision: number) {
  const { teamId, projectId, _id } = doc

  if (revision !== doc.revision && !(await deps.store.version(teamId, projectId, _id, revision)))
    throw new AppError(404, 'version_unavailable', 'This version is not available')
}

export async function suggestCorrection(
  deps: DeliverableDeps,
  actor: ProjectActor,
  place: CorrectionPlace,
  id: string,
  revision: number,
) {
  const { doc, target, canReport } = await open(deps, actor, place)

  if (!canReport) throw forbidden()
  await kept(deps, doc, revision)
  await suggestVersion({ ...target, _id: id }, revision, sourceOf(actor), deps.now())
  const row = await getCorrection(target, id)

  if (!row) throw missing()
  if (row.candidate?.revision !== revision)
    throw row.status === 'open' && row.history.length >= CORRECTION_LIMITS.events
      ? new AppError(409, 'correction_history_full', 'This correction has too many suggestions')
      : changed()

  return correctionView(row)
}

/** A Bot saved a new text: it may have fixed what is open, and a person still has to look. */
export async function suggestFromBot(
  deps: DeliverableDeps,
  actor: ProjectActor,
  place: CorrectionPlace,
  revision: number,
  bot: DeliverableBot,
) {
  if (!deliverableCorrectionsOn(actor.teamId)) return
  const target = { teamId: actor.teamId, ...place }

  await suggestVersion(target, revision, sourceOf(actor, bot), deps.now())
}

export async function decideCorrection(
  deps: DeliverableDeps,
  actor: ProjectActor,
  place: CorrectionPlace,
  id: string,
  decision: { expectedSequence: number; revision?: number },
) {
  const { doc, target, canConfirm } = await open(deps, actor, place)

  if (!canConfirm) throw forbidden()
  const row = await getCorrection(target, id)

  if (!row) throw missing()
  const { expectedSequence, revision } = decision
  const by = sourceOf(actor)

  if (revision !== undefined) {
    await kept(deps, doc, revision)
    if (revision < seenRevision(row))
      throw new AppError(409, 'version_before_problem', 'This version is older than the problem')
  }
  const saved =
    revision === undefined
      ? await reopenCorrection(target, id, expectedSequence, doc.revision, by, deps.now())
      : await confirmCorrection(target, id, expectedSequence, revision, by, deps.now())

  if (!saved) throw changed()

  return correctionView(saved)
}
