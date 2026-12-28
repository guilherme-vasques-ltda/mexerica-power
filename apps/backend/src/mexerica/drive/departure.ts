// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { db } from '@/lib/db'

import { publicLinks } from './public-link-store'

import type { DocumentRow } from './storage'
import type { ClientSession } from 'mongodb'

// Keep account removal separate from a membership change. A later invitation
// must not silently restore a former publication or an old collaborator grant.
export async function revokeDriveMembership(
  teamId: string,
  userId: string,
  session: ClientSession,
) {
  const personal = { teamId: teamId.toLowerCase(), scope: 'personal' as const }
  const ownerId = userId.toLowerCase()
  const rows = db().collection<DocumentRow>('mexerica_drive_documents')

  await rows.updateMany(
    { teamId: personal.teamId, 'review.createdBy': ownerId },
    { $unset: { review: '' }, $inc: { sequence: 1 } },
    { session },
  )
  await publicLinks().deleteMany({ teamId: personal.teamId, createdBy: ownerId }, { session })
  await rows.updateMany(
    { ...personal, ownerId },
    {
      $unset: { published: '', publicationId: '' },
      $set: { grants: [] },
      $inc: { sequence: 1 },
    },
    { session },
  )
  const grant = { kind: 'user' as const, id: ownerId }

  await rows.updateMany(
    { ...personal, grants: { $elemMatch: grant } },
    {
      $pull: { grants: grant },
      $inc: { sequence: 1 },
    },
    { session },
  )
}
