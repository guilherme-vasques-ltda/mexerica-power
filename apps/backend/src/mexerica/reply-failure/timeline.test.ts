import { describe, expect, test } from 'bun:test'

import { serializeTimelineEvents } from '@/routes/agent/conversation-timeline'

import { replyFailureCapabilities, replyFailureLines, wantsReplyFailures } from './timeline'

import type { ConversationTimelineEvent } from '@/lib/agent/db/timeline-events'

const at = new Date('2026-12-11T10:00:00Z')
const failed = (extra: Record<string, unknown> = {}) =>
  ({
    kind: 'agent_reply_failed',
    at,
    actorId: 'system',
    agentId: 'ops',
    ...extra,
  }) as ConversationTimelineEvent

describe("a channel's couldn't-reply record, between app and server (MEP-430)", () => {
  test('the server announces it, and only the exact ask turns it on', () => {
    expect(replyFailureCapabilities()).toEqual({ channelReplyFailures: true })
    expect(wantsReplyFailures('include')).toBe(true)
    for (const ask of [undefined, '', 'true', 'omit']) expect(wantsReplyFailures(ask)).toBe(false)
  })

  test('an app that asks gets the agent and its reason code, and nothing else stored', () => {
    expect(replyFailureLines([failed({ reason: 'auth' })])).toEqual([
      {
        kind: 'agent_reply_failed',
        at: '2026-12-11T10:00:00.000Z',
        text: 'A Bot could not reply.',
        agentId: 'ops',
        reason: 'auth',
      },
    ])
    expect(
      replyFailureLines([failed({ reason: 'unknown', cause: 'context_too_long' })])[0],
    ).toMatchObject({ reason: 'unknown', cause: 'context_too_long' })
  })

  test('only a Bot that is a guest in the chat is marked as one', () => {
    const lines = replyFailureLines(
      [failed({ reason: 'opencode_config' }), failed({ agentId: 'own', reason: 'auth' })],
      ['ops'],
    )

    expect(lines.map((line) => [line.agentId, line.guest])).toEqual([
      ['ops', true],
      ['own', undefined],
    ])
  })

  test('an app that does not ask sees the timeline it always saw', () => {
    const invited: ConversationTimelineEvent = {
      kind: 'participant_invited',
      at,
      actorId: 'alice',
      targetId: 'bob',
    }
    const shown = serializeTimelineEvents([invited, failed({ reason: 'usage' })], new Map())

    expect(shown.map((event) => event.kind)).toEqual(['participant_invited'])
  })

  test("a record from an older server reads as unknown, and its old line's words stay stored", () => {
    const old = failed({
      agentName: 'Ops',
      reason: 'its Claude Code sign-in is no longer valid.',
      cause: 'auth',
      verifyUrl: 'https://example.com/verify',
    })

    expect(replyFailureLines([old])).toEqual([
      {
        kind: 'agent_reply_failed',
        at: '2026-12-11T10:00:00.000Z',
        text: 'A Bot could not reply.',
        agentId: 'ops',
        reason: 'unknown',
      },
    ])
  })

  test('a record that names no agent, and every other kind, adds no line', () => {
    expect(replyFailureLines([failed({ agentId: undefined, reason: 'auth' })])).toEqual([])
    expect(
      replyFailureLines([{ kind: 'bot_changed', at, actorId: 'alice', via: 'new_bot' }]),
    ).toEqual([])
    expect(replyFailureLines()).toEqual([])
  })
})
