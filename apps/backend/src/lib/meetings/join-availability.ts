import { config } from '@/config'
import { isTeamAllowedGlobalRecall } from '@/config/meetings'

import { meetingRecallByokAccounts } from './byok-store'

export function meetingJoinExposed(paused: boolean): boolean {
  return !paused
}

export type MeetingJoinAvailability =
  'team' | 'managed' | 'paused' | 'key_rejected' | 'not_configured' | 'unknown'

export async function meetingJoinAvailability(teamId: string): Promise<MeetingJoinAvailability> {
  const { recall, newJoinsPaused } = config.meetings

  if (!meetingJoinExposed(newJoinsPaused)) return 'paused'
  try {
    const binding = await meetingRecallByokAccounts().findOne(
      { teamId },
      { projection: { _id: 1, keyRejectedAt: 1 } },
    )

    if (binding) return binding.keyRejectedAt ? 'key_rejected' : 'team'

    return isTeamAllowedGlobalRecall(teamId, recall) ? 'managed' : 'not_configured'
  } catch {
    return 'unknown'
  }
}
