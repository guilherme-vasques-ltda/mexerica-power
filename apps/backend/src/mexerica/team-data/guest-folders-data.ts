import {
  EVENT_COLLECTION,
  SHARE_COLLECTION,
  VERSION_COLLECTION,
  events,
  shares,
  versions,
} from '../guest-folders/store'

import type { TeamDataEntry } from './registry'

export const GUEST_FOLDERS_DATA: TeamDataEntry[] = [
  {
    collection: SHARE_COLLECTION,
    holds: 'Invitations and permissions for guests of isolated folders',
    exported: false,
    why: 'A guest link belongs to the server that issued it',
    eraseTeam: (teamId) => shares().deleteMany({ teamId }),
    eraseAccount: (ownerId) => shares().deleteMany({ ownerId }),
  },
  {
    collection: VERSION_COLLECTION,
    holds: 'The published changes guests can see in an isolated folder',
    exported: false,
    why: 'The owner chooses where to publish their changes',
    eraseTeam: (teamId) => versions().deleteMany({ teamId }),
    eraseAccount: (ownerId) => versions().deleteMany({ ownerId }),
  },
  {
    collection: EVENT_COLLECTION,
    holds: 'Guest messages and activity in isolated folders',
    exported: false,
    why: 'Activity is kept with the invitations on the source server',
    eraseTeam: (teamId) => events().deleteMany({ teamId }),
    eraseAccount: (ownerId) => events().deleteMany({ ownerId }),
  },
]
