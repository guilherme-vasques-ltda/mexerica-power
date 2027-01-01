// Corrections a deliverable still needs (MEP-2646). A correction names a problem and stays open
// through every new version until a person confirms, on the exact version they read, that it is
// fixed. It is neither a comment nor the approval of the document. Its text is data.
import { z } from 'zod'

import { DELIVERABLE_ID } from '../schema'

import type { DeliverableSource } from '../schema'

export const CORRECTION_LIMITS = { text: 2_000, perDeliverable: 200, events: 100 } as const

export type CorrectionEvent = {
  action: 'opened' | 'suggested' | 'confirmed' | 'reopened'
  /** The version the person or Bot was on. */
  revision: number
  by: DeliverableSource
  at: Date
}

export type CorrectionDoc = {
  /** Made by the app, so sending the same report twice keeps one. */
  _id: string
  teamId: string
  projectId: string
  deliverableId: string
  /** The comment it came from, when it came from one. */
  commentId?: string
  text: string
  status: 'open' | 'confirmed'
  openedRevision: number
  /** The version that may have fixed it. A suggestion closes nothing. */
  candidate?: { revision: number; by: DeliverableSource; at: Date }
  confirmation?: { revision: number; userId: string; at: Date }
  history: CorrectionEvent[]
  /** Goes up with each decision, so one made on an old screen is refused. */
  sequence: number
}

/** The version the problem was last seen in: where it was reported or, later, reopened. */
export const seenRevision = (row: Pick<CorrectionDoc, 'history' | 'openedRevision'>) =>
  row.history.findLast((event) => event.action === 'reopened')?.revision ?? row.openedRevision

const id = z.string().regex(DELIVERABLE_ID)
const revision = z.number().int().positive().safe()
const expectedSequence = z.number().int().positive().safe()

export const createCorrectionSchema = z.union([
  z.object({ id, text: z.string().trim().min(1).max(CORRECTION_LIMITS.text) }).strict(),
  z.object({ id, commentId: id }).strict(),
])
export const suggestSchema = z.object({ revision }).strict()
export const confirmSchema = z.object({ revision, expectedSequence }).strict()
export const reopenSchema = z.object({ expectedSequence }).strict()

export type CreateCorrection = z.infer<typeof createCorrectionSchema>
