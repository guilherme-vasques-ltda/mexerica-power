import { eraseAccountMeetingBots, eraseTeamMeetingBots } from '@/lib/meetings/bot-store'

import type { TeamDataEntry } from './registry'

export const MEETINGS_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_meeting_bots',
    holds:
      'Lifecycle, account source, and billable duration of meeting bots sent by a team or person',
    exported: false,
    why: 'Operational bot lifecycle and metering state of the source server',
    eraseTeam: eraseTeamMeetingBots,
    eraseAccount: eraseAccountMeetingBots,
    expiresWithin: '13 months',
  },
]
