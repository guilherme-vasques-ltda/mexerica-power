// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'

import { approvedFirst } from './local-cua-approval'
import { meetingToolModule } from './meetings'

import type { PreviewToolContext } from '../preview-tool-context'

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

  test('approvedFirst never bypasses meeting_join even under Full Access on non-asking runtimes', async () => {
    let called = false
    const frames: Record<string, unknown>[] = []
    const wrapped = approvedFirst(
      {
        definitions: [],
        handlers: () => ({
          meeting_join: () => {
            called = true

            return Promise.resolve({ content: [{ type: 'text', text: 'ok' }] })
          },
        }),
      },
      ['meeting_join'],
      {
        bypass: () => Promise.resolve(true),
        publish: (_ctx, frame) => {
          frames.push(frame)

          return Promise.resolve()
        },
        register: (wait) => Promise.resolve({ ...wait, waitId: wait.waitId ?? 'w', createdAt: 1 }),
        await: () =>
          Promise.resolve({
            status: 'decided' as const,
            decision: { payload: { decision: 'denied' as const }, resolvedAt: 2 },
          }),
        timeoutMs: 1_000,
        ownerBotChat: () => Promise.resolve(false),
      },
    )

    const ctx = {
      userId: 'u1',
      teamId: 'team-allowed',
      sessionId: 's1',
      locale: 'pt-BR',
      agentRuntime: 'opencode',
    } as PreviewToolContext

    const result = await wrapped.handlers(ctx).meeting_join!({
      label: 'Entrar na call',
      url: 'https://meet.google.com/abc-defg-hij',
    })

    expect(called).toBe(false)
    expect(frames.some((frame) => frame.type === 'tool-approval-request')).toBe(true)
    expect(result).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: 'Not run: Joining a meeting was not approved.' }],
    })
  })
})
