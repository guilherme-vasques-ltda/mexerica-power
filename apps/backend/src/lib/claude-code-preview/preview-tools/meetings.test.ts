// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'

import { meetingToolModule } from './meetings'

const realMeetings = { ...config.meetings }

beforeEach(() => {
  config.meetings.recall = {
    apiKey: 'key',
    region: 'us-west-2',
    webhookSecret: 'whsec_x',
    sttProvider: 'deepgram',
    deepgramModel: 'nova-3',
    sttLanguage: 'multi',
    useSeparateStreams: false,
    allowedTeams: ['team-allowed'],
    botsPerTeamPerDay: 20,
    maxConcurrentBotsPerTeam: 1,
    waitingRoomTimeoutSeconds: 300,
    nooneJoinedTimeoutSeconds: 300,
    maxDurationSeconds: 7_200,
  }
})

afterEach(() => {
  config.meetings.recall = realMeetings.recall
})

describe('meetingToolModule', () => {
  test('hides meeting tools for workspaces outside RECALL_ALLOWED_TEAMS', () => {
    expect(meetingToolModule({ teamId: 'team-denied' }).definitions).toEqual([])
    expect(
      meetingToolModule({ teamId: 'team-allowed' }).definitions.map(
        (d) => (d as { name: string }).name,
      ),
    ).toEqual([
      'meeting_join',
      'meeting_chat',
      'meeting_speak',
      'meeting_leave',
      'meeting_transcript_read',
    ])
  })
})
