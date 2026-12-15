import { computerWaits } from '../computer-wait/store'

import type { TeamDataEntry } from './registry'

export const COMPUTER_WAIT_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_computer_waits',
    holds:
      'Sends held for an offline computer (MEP-796): consent, deadline, outcome and the message until it runs or its draft is discarded',
    exported: false,
    why: 'A held send belongs to the server and computer it waited for; another server must not run it',
    expiresWithin: '30 days after the send ran, expired, failed or was cancelled',
    eraseTeam: (teamId) => computerWaits().deleteMany({ teamId }),
    eraseAccount: (userId) =>
      computerWaits().deleteMany({
        $or: [{ ownerUserId: userId }, { actorUserId: userId }, { deviceOwnerUserId: userId }],
      }),
  },
]
