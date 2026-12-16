// Break the pre-existing routes/agent constants ↔ run-pump-helpers init-order
// cycle the composer's imports would otherwise trip (same as sibling preview tests).
import '@/routes/agent'

import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { forgetConversationPreviewSession } from '@/lib/agent/db/conversations-runtime'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { createAgentRun } from '@/routes/agent/run-registry'

import {
  anchorMatchesSession,
  clearPromptCacheTimeMemory,
  clientTimeUpdateBlock,
  promptCacheTimeEpoch,
  renewPromptCacheTimeAnchor,
  resolvePromptCacheTime,
  withClientTimeUpdate,
} from './prompt-cache-time'

import type { PromptCacheTimeConversation } from './prompt-cache-time'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

let memory = portabilityDb()

useDb({ db: () => memory })

const { buildPreviewSystemPrompt } = await import('@/lib/claude-code-preview/preview-prompt')
const { preparePreviewTurn } = await import('@/routes/agent/chat-preview-prepare')

const TEAM = new ObjectId().toHexString()
const USER = new ObjectId().toHexString()
// Local America/Sao_Paulo clock across day 1 (20:30, 22:30, 23:55) and day 2 (00:05).
const PRE_UTC_MIDNIGHT = new Date('2026-12-14T23:30:00Z')
const POST_UTC_SAME_LOCAL = new Date('2026-12-15T01:30:00Z')
const BEFORE_LOCAL_MIDNIGHT = new Date('2026-12-15T02:55:00Z')
const AFTER_LOCAL_MIDNIGHT = new Date('2026-12-15T03:05:00Z')

function seedUserTimeZone(timeZone: string, userId = USER, teamId = TEAM) {
  const rows = memory.rows('mexerica_berga_brief_preferences')
  const existing = rows.find((row) => row.teamId === teamId && row.userId === userId)

  if (existing) existing.timeZone = timeZone
  else rows.push({ teamId, userId, timeZone })
}

function seedConversation(
  sessionId: string,
  extra: Partial<AgentConversation & PromptCacheTimeConversation> = {},
): AgentConversation & PromptCacheTimeConversation {
  const doc: AgentConversation & PromptCacheTimeConversation = {
    sessionId,
    teamId: TEAM,
    userId: USER,
    title: 'Cache stability test',
    firstMessage: 'hello',
    messageCount: 1,
    createdAt: PRE_UTC_MIDNIGHT,
    lastActiveAt: PRE_UTC_MIDNIGHT,
    ...extra,
  }

  memory.rows('agent_conversations').push(doc)

  return doc
}

function turnArgs(
  sessionId: string,
  extra: Partial<PreviewChatTurnArgs> = {},
): PreviewChatTurnArgs {
  return {
    run: createAgentRun(USER, sessionId, `stream-${new ObjectId().toHexString()}`),
    sessionId,
    teamId: TEAM,
    userId: USER,
    origin: 'user',
    messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'What day is today?' }] }],
    firstMessage: 'What day is today?',
    locale: 'pt-BR',
    endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'claude-code' },
    ...extra,
  }
}

beforeEach(() => {
  memory = portabilityDb()
  clearPromptCacheTimeMemory()
  seedUserTimeZone('America/Sao_Paulo')
})

afterEach(() => {
  setSystemTime()
  clearPromptCacheTimeMemory()
})

describe('pure prompt-cache-time helpers', () => {
  test('promptCacheTimeEpoch reflects home, compaction, manual, and explicit epochs', () => {
    expect(promptCacheTimeEpoch(null)).toBe('0:0:0')
    expect(promptCacheTimeEpoch({ sessionHomeEpoch: 2, compactionMessageCount: 14 })).toBe('2:14:0')
    expect(promptCacheTimeEpoch({ mexericaPromptCacheEpoch: 3 }, 'custom')).toBe('0:0:3:custom')
  })

  test('anchorMatchesSession binds turn-1 anchor to openabSessionId and rejects mismatches', () => {
    const turn1 = {
      epoch: '0:0:0',
      userId: USER,
      timeZone: 'America/Sao_Paulo',
      date: '2026-12-14',
    }

    expect(anchorMatchesSession(turn1, { epoch: '0:0:0', userId: USER })).toBe(true)
    expect(
      anchorMatchesSession(turn1, { epoch: '0:0:0', userId: USER, openabSessionId: 'oa-1' }),
    ).toBe(true)

    const bound = { ...turn1, openabSessionId: 'oa-1' }

    expect(
      anchorMatchesSession(bound, { epoch: '0:0:0', userId: USER, openabSessionId: 'oa-1' }),
    ).toBe(true)
    expect(anchorMatchesSession(bound, { epoch: '0:0:0', userId: USER })).toBe(false)
    expect(
      anchorMatchesSession(bound, { epoch: '0:0:0', userId: USER, openabSessionId: 'oa-2' }),
    ).toBe(false)
    expect(
      anchorMatchesSession(bound, { epoch: '0:12:0', userId: USER, openabSessionId: 'oa-1' }),
    ).toBe(false)
    expect(
      anchorMatchesSession(bound, { epoch: '0:0:0', userId: 'other', openabSessionId: 'oa-1' }),
    ).toBe(false)
  })

  test('clientTimeUpdateBlock stays empty until the user local date or timezone changes', () => {
    const anchor = { timeZone: 'America/Sao_Paulo', date: '2026-12-14' }

    // Same local calendar day even after UTC midnight.
    expect(clientTimeUpdateBlock(anchor, 'America/Sao_Paulo', PRE_UTC_MIDNIGHT)).toBe('')
    expect(clientTimeUpdateBlock(anchor, 'America/Sao_Paulo', POST_UTC_SAME_LOCAL)).toBe('')
    expect(clientTimeUpdateBlock(anchor, 'America/Sao_Paulo', BEFORE_LOCAL_MIDNIGHT)).toBe('')

    const afterMidnight = clientTimeUpdateBlock(anchor, 'America/Sao_Paulo', AFTER_LOCAL_MIDNIGHT)

    expect(afterMidnight).toContain('<mexerica_client_time_update>')
    expect(afterMidnight).toContain('<timezone>America/Sao_Paulo</timezone>')
    expect(afterMidnight).toContain('<current_date>2026-12-15</current_date>')
    expect(afterMidnight).toContain('was 2026-12-14')

    // Timezone change also updates incrementally without altering the prefix.
    const movedZone = clientTimeUpdateBlock(anchor, 'Asia/Tokyo', BEFORE_LOCAL_MIDNIGHT)

    expect(movedZone).toContain('<timezone>Asia/Tokyo</timezone>')
    expect(movedZone).toContain('<current_date>2026-12-15</current_date>')
    expect(movedZone).toContain('America/Sao_Paulo')
  })
})

describe('buildPreviewSystemPrompt midnight stability', () => {
  test.each([false, true])(
    'same session before and after midnight keeps buildPreviewSystemPrompt byte-for-byte identical (coordinationOnly=%s)',
    async (coordinationOnly) => {
      const sessionId = `midnight-${String(coordinationOnly)}`
      const conversation = seedConversation(sessionId)

      const before = await buildPreviewSystemPrompt({
        teamId: TEAM,
        userId: USER,
        sessionId,
        locale: 'pt-BR',
        coordinationOnly,
        promptCacheTime: { now: BEFORE_LOCAL_MIDNIGHT },
      })

      expect(before).toContain('<timezone>America/Sao_Paulo</timezone>')
      expect(before).toContain('<current_date>2026-12-14</current_date>')

      // Simulate OpenAB attaching the live inner session after turn 1.
      conversation.claudeCodePreview = {
        openabSessionId: 'oa-live-1',
        runtimeUrl: 'wss://runtime.invalid/acp',
      }

      const after = await buildPreviewSystemPrompt({
        teamId: TEAM,
        userId: USER,
        sessionId,
        locale: 'pt-BR',
        coordinationOnly,
        promptCacheTime: { now: AFTER_LOCAL_MIDNIGHT },
      })

      expect(after).toBe(before)
      expect(conversation.mexericaPromptCacheTime?.openabSessionId).toBe('oa-live-1')
    },
  )

  test('incremental date update arrives in the user turn ONLY after local midnight', async () => {
    const sessionId = 'incremental-turn'

    seedConversation(sessionId)

    // Turn 1: opens at 20:30 local on day 1.
    setSystemTime(PRE_UTC_MIDNIGHT)
    const turn1 = await preparePreviewTurn(turnArgs(sessionId), 'req-1')

    expect(turn1.systemPrompt).toContain('<current_date>2026-12-14</current_date>')
    expect(turn1.message).not.toContain('<mexerica_client_time_update>')

    // Turn 2: 22:30 local (past UTC midnight, still day 1 locally).
    setSystemTime(POST_UTC_SAME_LOCAL)
    const turn2 = await preparePreviewTurn(turnArgs(sessionId), 'req-2')

    expect(turn2.systemPrompt).toBe(turn1.systemPrompt)
    expect(turn2.message).not.toContain('<mexerica_client_time_update>')

    // Turn 3: 00:05 local (crossed local midnight into day 2).
    setSystemTime(AFTER_LOCAL_MIDNIGHT)
    const turn3 = await preparePreviewTurn(turnArgs(sessionId), 'req-3')

    expect(turn3.systemPrompt).toBe(turn1.systemPrompt)
    expect(turn3.message).toContain('<mexerica_client_time_update>')
    expect(turn3.message).toContain('<timezone>America/Sao_Paulo</timezone>')
    expect(turn3.message).toContain('<current_date>2026-12-15</current_date>')
    expect(turn3.message).toContain('was 2026-12-14')
  })

  test('mid-session timezone change preserves systemPrompt prefix and updates turn incrementally', async () => {
    const sessionId = 'timezone-change'

    seedConversation(sessionId)

    const before = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: USER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: BEFORE_LOCAL_MIDNIGHT },
    })

    seedUserTimeZone('Asia/Tokyo')

    const after = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: USER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: BEFORE_LOCAL_MIDNIGHT },
    })

    expect(after).toBe(before)

    const turnContext = await withClientTimeUpdate(
      {
        teamId: TEAM,
        userId: USER,
        sessionId,
        promptCacheTime: { now: BEFORE_LOCAL_MIDNIGHT },
      },
      'Page context',
    )

    expect(turnContext).toStartWith('Page context\n\n<mexerica_client_time_update>')
    expect(turnContext).toContain('<timezone>Asia/Tokyo</timezone>')
    expect(turnContext).toContain('<current_date>2026-12-15</current_date>')
  })
})

describe('new session, compaction epoch, and explicit renewal', () => {
  test('a new session opens with the current local date and emits no turn update', async () => {
    seedConversation('sess-old')
    seedConversation('sess-new')

    const oldPrompt = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: USER,
      sessionId: 'sess-old',
      locale: 'en',
      promptCacheTime: { now: BEFORE_LOCAL_MIDNIGHT },
    })
    const newPrompt = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: USER,
      sessionId: 'sess-new',
      locale: 'en',
      promptCacheTime: { now: AFTER_LOCAL_MIDNIGHT },
    })

    expect(oldPrompt).toContain('<current_date>2026-12-14</current_date>')
    expect(newPrompt).toContain('<current_date>2026-12-15</current_date>')
    expect(
      await withClientTimeUpdate(
        {
          teamId: TEAM,
          userId: USER,
          sessionId: 'sess-new',
          promptCacheTime: { now: AFTER_LOCAL_MIDNIGHT },
        },
        undefined,
      ),
    ).toBeUndefined()
  })

  test('compaction epoch and home epoch changes renew the opening anchor automatically', async () => {
    const sessionId = 'compacted-session'
    const conversation = seedConversation(sessionId)

    const initial = await resolvePromptCacheTime({
      teamId: TEAM,
      userId: USER,
      sessionId,
      now: BEFORE_LOCAL_MIDNIGHT,
    })

    expect(initial.anchor?.date).toBe('2026-12-14')

    // Durable compaction bumps compactionMessageCount -> new compaction epoch.
    conversation.compactionMessageCount = 24
    const afterCompaction = await resolvePromptCacheTime({
      teamId: TEAM,
      userId: USER,
      sessionId,
      now: AFTER_LOCAL_MIDNIGHT,
    })

    expect(afterCompaction.anchor?.date).toBe('2026-12-15')
    expect(afterCompaction.systemBlock).toContain('<current_date>2026-12-15</current_date>')
    expect(afterCompaction.turnUpdate).toBe('')

    // Next day + runtime move / archive restore bumps sessionHomeEpoch.
    const nextDay = new Date('2026-12-16T04:00:00Z')

    conversation.sessionHomeEpoch = 1
    const afterHomeEpoch = await resolvePromptCacheTime({
      teamId: TEAM,
      userId: USER,
      sessionId,
      now: nextDay,
    })

    expect(afterHomeEpoch.anchor?.date).toBe('2026-12-16')
    expect(afterHomeEpoch.turnUpdate).toBe('')
  })

  test('explicit renewal via renewPromptCacheTimeAnchor, renew flag, or lost session re-anchors to current date', async () => {
    const sessionId = 'explicit-renew'
    const conversation = seedConversation(sessionId, {
      claudeCodePreview: { openabSessionId: 'oa-1', runtimeUrl: 'wss://runtime.invalid/acp' },
    })

    const initial = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: USER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: BEFORE_LOCAL_MIDNIGHT },
    })

    expect(initial).toContain('<current_date>2026-12-14</current_date>')

    // Explicit renewal bumps durable epoch and clears process-local cache.
    await renewPromptCacheTimeAnchor({ sessionId, teamId: TEAM })
    expect(conversation.mexericaPromptCacheEpoch).toBe(1)

    const renewed = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: USER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: AFTER_LOCAL_MIDNIGHT },
    })

    expect(renewed).toContain('<current_date>2026-12-15</current_date>')
    expect(
      await withClientTimeUpdate(
        {
          teamId: TEAM,
          userId: USER,
          sessionId,
          promptCacheTime: { now: AFTER_LOCAL_MIDNIGHT },
        },
        undefined,
      ),
    ).toBeUndefined()

    // Forgetting a lost session also renews the anchor for the replacement session.
    const twoDaysLater = new Date('2026-12-17T04:00:00Z')

    await forgetConversationPreviewSession(sessionId, TEAM, 'oa-1')
    const afterLostSession = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: USER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: twoDaysLater },
    })

    expect(afterLostSession).toContain('<current_date>2026-12-17</current_date>')

    // Explicit renew flag forces re-anchoring on demand.
    const threeDaysLater = new Date('2026-12-18T04:00:00Z')
    const forced = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: USER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: threeDaysLater, renew: true },
    })

    expect(forced).toContain('<current_date>2026-12-18</current_date>')

    // Explicit epoch override also starts a fresh anchor for the new epoch.
    const fourDaysLater = new Date('2026-12-19T04:00:00Z')
    const nextEpoch = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: USER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: fourDaysLater, epoch: 'compaction-2' },
    })

    expect(nextEpoch).toContain('<current_date>2026-12-19</current_date>')
  })

  test('passing a pre-fetched conversation (as sessionConfigRestoreContext does) preserves the frozen anchor across replicas after midnight', async () => {
    const sessionId = 'restore-after-midnight'
    const conversation = seedConversation(sessionId)

    const initial = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: USER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: BEFORE_LOCAL_MIDNIGHT },
    })

    // Simulate another backend replica with empty in-memory cache restoring after midnight.
    clearPromptCacheTimeMemory()
    setSystemTime(AFTER_LOCAL_MIDNIGHT)

    const restored = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: USER,
      sessionId,
      locale: 'en',
      promptCacheTime: { conversation },
    })

    expect(restored).toBe(initial)
  })

  test('mexerica-engine skips client time updates', async () => {
    const sessionId = 'engine-session'

    seedConversation(sessionId)
    await resolvePromptCacheTime({
      teamId: TEAM,
      userId: USER,
      sessionId,
      now: BEFORE_LOCAL_MIDNIGHT,
    })

    const result = await withClientTimeUpdate(
      {
        teamId: TEAM,
        userId: USER,
        sessionId,
        provider: 'mexerica-engine',
        promptCacheTime: { now: AFTER_LOCAL_MIDNIGHT },
      },
      'Keep me',
    )

    expect(result).toBe('Keep me')
  })
})
