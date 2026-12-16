import { eraseAccountMeetingBots, eraseTeamMeetingBots } from '@/lib/meetings/bot-store'
import { eraseTeamRecallByok } from '@/lib/meetings/byok-store'
import {
  eraseAccountMeetingTranscripts,
  eraseTeamMeetingTranscripts,
} from '@/lib/meetings/transcript-store'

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
  {
    collection: 'mexerica_meeting_byok_accounts',
    holds: 'Sealed workspace-owned Recall.ai API key and region configuration for meeting bots',
    exported: false,
    why: 'Third-party API credential sealed to the source server key',
    eraseTeam: eraseTeamRecallByok,
  },
  {
    collection: 'mexerica_meeting_transcripts',
    holds: 'Buffered meeting transcript and chat segments collected before end-of-call archival',
    exported: false,
    why: 'Temporary meeting transcript buffer prior to Drive archival',
    eraseTeam: eraseTeamMeetingTranscripts,
    eraseAccount: eraseAccountMeetingTranscripts,
    expiresWithin: '90 days',
  },
]
