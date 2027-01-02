import { ObjectId } from 'mongodb'

import { withTransaction } from '@/lib/db'
import { users } from '@/lib/identity/shared'

import {
  EVENT_COLLECTION,
  SHARE_COLLECTION,
  VERSION_COLLECTION,
  eraseGuestFolders,
} from '../guest-folders/store'

import { fenceRow } from './fence'

import type { TeamDataEntry } from './registry'

const eraseTeam = (teamId: string) =>
  withTransaction((session) => eraseGuestFolders({ teamId }, session))

const eraseAccount = (ownerId: string) =>
  withTransaction(async (session) => {
    // A publish that started before the deadline must commit before the sweep or retry against
    // the overdue account. The account may already be gone when this eraser runs.
    if (ObjectId.isValid(ownerId)) await fenceRow(users(), { _id: new ObjectId(ownerId) }, session)
    await eraseGuestFolders({ ownerId }, session)
  })

export const GUEST_FOLDERS_DATA: TeamDataEntry[] = [
  {
    collection: SHARE_COLLECTION,
    holds: 'Invitations and permissions for guests of isolated folders',
    exported: false,
    why: 'A guest link belongs to the server that issued it',
    eraseTeam,
    eraseAccount,
  },
  {
    collection: VERSION_COLLECTION,
    holds: 'The published changes guests can see in an isolated folder',
    exported: false,
    why: 'The owner chooses where to publish their changes',
    eraseTeam,
    eraseAccount,
  },
  {
    collection: EVENT_COLLECTION,
    holds: 'Guest messages and activity in isolated folders',
    exported: false,
    why: 'Activity is kept with the invitations on the source server',
    eraseTeam,
    eraseAccount,
  },
]
