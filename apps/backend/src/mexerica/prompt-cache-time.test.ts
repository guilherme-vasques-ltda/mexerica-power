// Break the pre-existing routes/agent constants ↔ run-pump-helpers init-order
// cycle the composer's imports would otherwise trip (same as sibling preview tests).
import '@/routes/agent'

import { afterEach, beforeEach, describe, expect, setSystemTime, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import {
  forgetConversationPreviewSession,
  markConversationWorkLost,
} from '@/lib/agent/db/conversations-runtime'
import { registry } from '@/lib/claude-code-preview/agent-chat-registry'
import { markBackgroundWorkLost } from '@/lib/claude-code-preview/background-work'
import { attachOpenAbSession } from '@/lib/claude-code-preview/openab-session-attach'
import { sessionConfigRestoreContext } from '@/lib/claude-code-preview/session-config-restore'
import { AppError } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { BERGA_SOURCE } from '@/mexerica/berga/marker'
import { agentStreamErrorFrame } from '@/routes/agent/errors'
import { createAgentRun } from '@/routes/agent/run-registry'

import {
  anchorMatchesSession,
  clearPromptCacheTimeMemory,
  clientTimeUpdateBlock,
  promptCacheTimeEpoch,
  PromptCacheTimeReadError,
  renewPromptCacheTimeAnchor,
  resolvePromptCacheTime,
  withClientTimeUpdate,
} from './prompt-cache-time'

import type { PromptCacheTimeConversation } from './prompt-cache-time'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { TeamPreviewClient, TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

let memory = portabilityDb()
let failCollection: string | null = null
let failConversationReads = false
let staleFirstConversationRead: Record<string, unknown> | null = null
let conversationUpdateCount = 0

useDb({
  db: () => ({
    collection: (name: string) => {
      const inner = memory.collection(name)
      const trackUpdate =
        name === 'agent_conversations'
          ? {
              updateOne: (...args: Parameters<typeof inner.updateOne>) => {
                conversationUpdateCount += 1

                return inner.updateOne(...args)
              },
            }
          : {}

      if (failCollection === name) {
        return {
          ...inner,
          findOne: () => Promise.reject(new Error(`${name} read failed`)),
          updateOne: () => {
            if (name === 'agent_conversations') conversationUpdateCount += 1

            return Promise.reject(new Error(`${name} write failed`))
          },
        }
      }
      if (name === 'agent_conversations' && (failConversationReads || staleFirstConversationRead)) {
        return {
          ...inner,
          ...trackUpdate,
          findOne: (filter: Record<string, unknown>, options?: Record<string, unknown>) => {
            const projection = options?.projection as Record<string, unknown> | undefined
            const isFullOrAnchorRead = !projection || 'mexericaPromptCacheTime' in projection

            if (failConversationReads && isFullOrAnchorRead) {
              return Promise.reject(new Error('agent_conversations read failed'))
            }
            if (staleFirstConversationRead) {
              const snapshot = staleFirstConversationRead

              staleFirstConversationRead = null

              return Promise.resolve(snapshot)
            }

            return inner.findOne(filter, options)
          },
        }
      }

      return name === 'agent_conversations' ? { ...inner, ...trackUpdate } : inner
    },
  }),
})

const { buildPreviewSystemPrompt } = await import('@/lib/claude-code-preview/preview-prompt')
const { preparePreviewTurn, turnPrompt } = await import('@/routes/agent/chat-preview-prepare')
const { runClaudeCodePreviewChatTurn } = await import('@/routes/agent/chat-preview-turn')

const TEAM = new ObjectId().toHexString()
const OWNER = new ObjectId().toHexString()
const GUEST = new ObjectId().toHexString()
// Local America/Sao_Paulo clock across day 1 (20:30, 22:30, 23:55) and day 2 (00:05).
const PRE_UTC_MIDNIGHT = new Date('2026-12-14T23:30:00Z')
const POST_UTC_SAME_LOCAL = new Date('2026-12-15T01:30:00Z')
const BEFORE_LOCAL_MIDNIGHT = new Date('2026-12-15T02:55:00Z')
const AFTER_LOCAL_MIDNIGHT = new Date('2026-12-15T03:05:00Z')

function seedUserTimeZone(timeZone: string, userId = OWNER, teamId = TEAM) {
  const rows = memory.rows('mexerica_berga_brief_preferences')
  const existing = rows.find((row) => row.teamId === teamId && row.userId === userId)

  if (existing) existing.timeZone = timeZone
  else rows.push({ teamId, userId, timeZone })
}

function clearUserTimeZone(userId = OWNER, teamId = TEAM) {
  const rows = memory.rows('mexerica_berga_brief_preferences')
  const index = rows.findIndex((row) => row.teamId === teamId && row.userId === userId)

  if (index >= 0) rows.splice(index, 1)
}

function seedConversation(
  sessionId: string,
  extra: Partial<AgentConversation & PromptCacheTimeConversation> = {},
): AgentConversation & PromptCacheTimeConversation {
  const doc: AgentConversation & PromptCacheTimeConversation = {
    sessionId,
    teamId: TEAM,
    userId: OWNER,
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
    run: createAgentRun(OWNER, sessionId, `stream-${new ObjectId().toHexString()}`),
    sessionId,
    teamId: TEAM,
    userId: OWNER,
    origin: 'user',
    messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'What day is today?' }] }],
    firstMessage: 'What day is today?',
    locale: 'pt-BR',
    endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'claude-code' },
    ...extra,
  }
}

function restoredPromptOf(restored: Awaited<ReturnType<typeof sessionConfigRestoreContext>>) {
  const meta = (restored as { _meta?: { systemPrompt?: { append?: string } } })._meta

  return meta?.systemPrompt?.append ?? ''
}

const noop = (): void => {
  return
}

function fakePreviewClient(overrides: Partial<TeamPreviewClient> = {}): TeamPreviewClient {
  return {
    initialize: () => Promise.resolve({}),
    getSessionExecutionState: () => Promise.resolve({ state: 'dormant' }),
    closeSession: () => Promise.resolve({}),
    sessionRequests: () => Promise.resolve({}),
    getRuntimeExecutionState: () => Promise.resolve({ sessions: [] }),
    runtimeLogin: () => Promise.resolve({ exitCode: 0 }),
    cancelRuntimeLogin: () => Promise.resolve({ cancelled: false }),
    runtimeLoginInput: () => Promise.resolve({ delivered: true }),
    onRuntimeLoginFrame: () => noop,
    createSession: () => Promise.resolve({ sessionId: 'oa-new' }),
    loadSession: () => Promise.resolve({ alive: true }),
    getSessionConfigOptions: () => Promise.resolve({ configOptions: [] }),
    setSessionConfigOption: () => Promise.resolve({ configOptions: [] }),
    prompt: () => Promise.resolve({}),
    cancel: noop,
    close: noop,
    onClosed: () => noop,
    onRetired: () => noop,
    onSessionUpdate: () => noop,
    onSessionPermission: () => noop,
    ...overrides,
  }
}

beforeEach(() => {
  memory = portabilityDb()
  failCollection = null
  failConversationReads = false
  staleFirstConversationRead = null
  conversationUpdateCount = 0
  clearPromptCacheTimeMemory()
  seedUserTimeZone('America/Sao_Paulo')
})

afterEach(() => {
  failCollection = null
  failConversationReads = false
  staleFirstConversationRead = null
  conversationUpdateCount = 0
  setSystemTime()
  clearPromptCacheTimeMemory()
})

describe('pure prompt-cache-time helpers', () => {
  test('promptCacheTimeEpoch reflects home, compaction, manual, and explicit epochs', () => {
    expect(promptCacheTimeEpoch(null)).toBe('0:0:0')
    expect(promptCacheTimeEpoch({ sessionHomeEpoch: 2, compactionMessageCount: 14 })).toBe('2:14:0')
    expect(promptCacheTimeEpoch({ mexericaPromptCacheEpoch: 3 }, 'custom')).toBe('0:0:3:custom')
  })

  test('anchorMatchesSession matches by epoch and openabSessionId regardless of actor', () => {
    const turn1 = {
      epoch: '0:0:0',
      timeZone: 'America/Sao_Paulo',
      date: '2026-12-14',
    }

    expect(anchorMatchesSession(turn1, { epoch: '0:0:0' })).toBe(true)
    expect(anchorMatchesSession(turn1, { epoch: '0:0:0', openabSessionId: 'oa-1' })).toBe(true)

    const bound = { ...turn1, openabSessionId: 'oa-1' }

    expect(anchorMatchesSession(bound, { epoch: '0:0:0', openabSessionId: 'oa-1' })).toBe(true)
    expect(anchorMatchesSession(bound, { epoch: '0:0:0' })).toBe(false)
    expect(anchorMatchesSession(bound, { epoch: '0:0:0', openabSessionId: 'oa-2' })).toBe(false)
    expect(anchorMatchesSession(bound, { epoch: '0:12:0', openabSessionId: 'oa-1' })).toBe(false)

    // Absent initial timezone anchor is valid and matches its epoch.
    const absent = { epoch: '0:0:0', timeZone: null, date: null }

    expect(anchorMatchesSession(absent, { epoch: '0:0:0' })).toBe(true)
    expect(
      anchorMatchesSession(
        { epoch: '0:0:0', timeZone: null, date: '2026-12-14' },
        { epoch: '0:0:0' },
      ),
    ).toBe(false)
  })

  test('clientTimeUpdateBlock stays empty until local date or timezone changes, including absent initial timezone', () => {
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

    const movedZone = clientTimeUpdateBlock(anchor, 'Asia/Tokyo', BEFORE_LOCAL_MIDNIGHT)

    expect(movedZone).toContain('<timezone>Asia/Tokyo</timezone>')
    expect(movedZone).toContain('<current_date>2026-12-15</current_date>')
    expect(movedZone).toContain('America/Sao_Paulo')

    // Session opened without a timezone emits nothing until one is configured, then updates incrementally.
    const absentAnchor = { timeZone: null, date: null }

    expect(clientTimeUpdateBlock(absentAnchor, null, BEFORE_LOCAL_MIDNIGHT)).toBe('')
    const configured = clientTimeUpdateBlock(
      absentAnchor,
      'America/Sao_Paulo',
      BEFORE_LOCAL_MIDNIGHT,
    )

    expect(configured).toContain('<mexerica_client_time_update>')
    expect(configured).toContain('<timezone>America/Sao_Paulo</timezone>')
    expect(configured).toContain('<current_date>2026-12-14</current_date>')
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
        userId: OWNER,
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
        userId: OWNER,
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

  test('resume turns carry the incremental date update after midnight while keeping systemPrompt frozen', async () => {
    const sessionId = 'resume-after-midnight'

    seedConversation(sessionId)

    // Pure turnPrompt contract: resume omits turnContext but keeps clientTimeUpdate.
    const pureResume = turnPrompt({
      resume: 'Carry on',
      inputs: [],
      turnContext: 'stale page context',
      clientTimeUpdate: '<mexerica_client_time_update>\nnew\n</mexerica_client_time_update>',
      carried: '',
    })

    expect(pureResume.text).toBe('Carry on')
    expect(pureResume.lead()).toContain('<mexerica_client_time_update>')
    expect(pureResume.lead()).not.toContain('stale page context')

    // Turn 1 before midnight anchors day 1.
    setSystemTime(BEFORE_LOCAL_MIDNIGHT)
    const initial = await preparePreviewTurn(turnArgs(sessionId), 'req-1')
    const sameDayResume = await preparePreviewTurn(
      turnArgs(sessionId, { resume: { reason: 'permission-decision' } }),
      'req-resume-same-day',
    )

    expect(sameDayResume.systemPrompt).toBe(initial.systemPrompt)
    expect(sameDayResume.message).not.toContain('<mexerica_client_time_update>')

    // Approval resume after midnight keeps systemPrompt identical and delivers date update in lead.
    setSystemTime(AFTER_LOCAL_MIDNIGHT)
    const afterMidnightResume = await preparePreviewTurn(
      turnArgs(sessionId, { resume: { reason: 'approval-decision' } }),
      'req-resume-next-day',
    )

    expect(afterMidnightResume.systemPrompt).toBe(initial.systemPrompt)
    expect(afterMidnightResume.text).toContain('command authorization')
    expect(afterMidnightResume.message).toContain('<mexerica_client_time_update>')
    expect(afterMidnightResume.message).toContain('<current_date>2026-12-15</current_date>')
    expect(afterMidnightResume.message).toContain('was 2026-12-14')
  })

  test('mid-session timezone change preserves systemPrompt prefix and updates turn incrementally', async () => {
    const sessionId = 'timezone-change'

    seedConversation(sessionId)

    const before = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: BEFORE_LOCAL_MIDNIGHT },
    })

    seedUserTimeZone('Asia/Tokyo')

    const after = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: BEFORE_LOCAL_MIDNIGHT },
    })

    expect(after).toBe(before)

    const turnContext = await withClientTimeUpdate(
      {
        teamId: TEAM,
        userId: OWNER,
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

describe('atomic conditional writes and concurrency', () => {
  test('multi-replica midnight CAS conflict adopts the winning persisted anchor without cache split', async () => {
    const sessionId = 'replica-race'
    const conversation = seedConversation(sessionId)
    const unanchoredRead = structuredClone(conversation)

    // Replica A wins at 23:55 (day 1).
    const replicaA = await resolvePromptCacheTime({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      now: BEFORE_LOCAL_MIDNIGHT,
    })

    expect(replicaA.anchor?.date).toBe('2026-12-14')

    // Simulate Replica B on a cold pod whose initial findOne returned the pre-write unanchored doc
    // before Replica A's commit: B's conditional updateOne conflicts, re-reads Mongo, and adopts A's anchor.
    clearPromptCacheTimeMemory()
    staleFirstConversationRead = unanchoredRead
    const replicaB = await resolvePromptCacheTime({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      now: AFTER_LOCAL_MIDNIGHT,
    })

    expect(replicaB.anchor?.date).toBe('2026-12-14')
    expect(replicaB.systemBlock).toBe(replicaA.systemBlock)
    expect(replicaB.turnUpdate).toContain('<current_date>2026-12-15</current_date>')
    expect(conversation.mexericaPromptCacheTime?.date).toBe('2026-12-14')
  })

  test('a stale pre-loaded snapshot with a bound anchor validates against Mongo and adopts newer generation', async () => {
    const sessionId = 'stale-bound-snapshot'
    const conversation = seedConversation(sessionId, {
      claudeCodePreview: { openabSessionId: 'oa-1', runtimeUrl: 'wss://runtime.invalid/acp' },
    })

    // Turn 1 anchors day 1 and binds oa-1.
    const day1 = await resolvePromptCacheTime({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      now: BEFORE_LOCAL_MIDNIGHT,
    })

    expect(day1.anchor).toEqual({
      epoch: '0:0:0',
      openabSessionId: 'oa-1',
      timeZone: 'America/Sao_Paulo',
      date: '2026-12-14',
    })
    // Caller holds a pre-loaded snapshot that already carries the bound day-1 anchor.
    const staleBoundSnapshot = structuredClone(conversation)

    // Compaction + renewal advance Mongo to a newer generation anchored on day 2.
    conversation.compactionMessageCount = 24
    conversation.mexericaPromptCacheEpoch = 1
    const fresh = await resolvePromptCacheTime({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      now: AFTER_LOCAL_MIDNIGHT,
    })

    expect(fresh.anchor?.date).toBe('2026-12-15')
    expect(fresh.anchor?.epoch).toBe('0:24:1')

    // Even with staleBoundSnapshot passed in, Mongo is checked authoritatively and day 2 wins.
    clearPromptCacheTimeMemory()
    const resolved = await resolvePromptCacheTime({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      conversation: staleBoundSnapshot,
      now: AFTER_LOCAL_MIDNIGHT,
    })
    const prompt = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      locale: 'en',
      promptCacheTime: { conversation: staleBoundSnapshot, now: AFTER_LOCAL_MIDNIGHT },
    })

    expect(resolved.anchor?.date).toBe('2026-12-15')
    expect(resolved.anchor?.epoch).toBe('0:24:1')
    expect(resolved.systemBlock).toBe(fresh.systemBlock)
    expect(prompt).toContain('<current_date>2026-12-15</current_date>')
    expect(conversation.mexericaPromptCacheTime?.date).toBe('2026-12-15')
  })

  test('a stale CAS write from pre-compaction read never overwrites a newer persisted anchor', async () => {
    const sessionId = 'stale-cas-write'
    const conversation = seedConversation(sessionId)
    const staleUnanchoredRead = structuredClone(conversation)

    conversation.compactionMessageCount = 24
    conversation.mexericaPromptCacheEpoch = 1
    const fresh = await resolvePromptCacheTime({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      now: AFTER_LOCAL_MIDNIGHT,
    })

    clearPromptCacheTimeMemory()
    staleFirstConversationRead = staleUnanchoredRead
    const delayed = await resolvePromptCacheTime({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      now: BEFORE_LOCAL_MIDNIGHT,
    })

    expect(conversation.mexericaPromptCacheTime?.date).toBe('2026-12-15')
    expect(conversation.mexericaPromptCacheTime?.epoch).toBe('0:24:1')
    expect(delayed.anchor?.date).toBe('2026-12-15')
    expect(delayed.systemBlock).toBe(fresh.systemBlock)
  })
})

describe('sessionConfigRestoreContext and shared sessions', () => {
  test('restoring a guest-opened shared session as owner preserves the guest anchor and never overwrites it', async () => {
    const sessionId = 'shared-restore'

    seedUserTimeZone('Europe/London', GUEST)
    seedUserTimeZone('America/Sao_Paulo', OWNER)
    const conversation = seedConversation(sessionId, {
      claudeCodePreview: {
        openabSessionId: 'oa-shared-1',
        runtimeUrl: 'wss://runtime.invalid/acp',
      },
    })

    // Guest opens the session on day 1 (Europe/London at 23:30 UTC -> day 1).
    setSystemTime(PRE_UTC_MIDNIGHT)
    const guestTurn = await preparePreviewTurn(
      turnArgs(sessionId, { actorUserId: GUEST }),
      'req-guest',
    )

    expect(guestTurn.systemPrompt).toContain('<timezone>Europe/London</timezone>')
    expect(guestTurn.systemPrompt).toContain('<current_date>2026-12-14</current_date>')
    expect(conversation.mexericaPromptCacheTime).toEqual({
      epoch: '0:0:0',
      openabSessionId: 'oa-shared-1',
      timeZone: 'Europe/London',
      date: '2026-12-14',
    })

    // Owner restores model config directly after midnight from another replica.
    clearPromptCacheTimeMemory()
    setSystemTime(AFTER_LOCAL_MIDNIGHT)
    const restored = await sessionConfigRestoreContext(conversation)
    const restoredPrompt = restoredPromptOf(restored)

    expect(restoredPrompt).toContain('<timezone>Europe/London</timezone>')
    expect(restoredPrompt).toContain('<current_date>2026-12-14</current_date>')
    expect(conversation.mexericaPromptCacheTime).toEqual({
      epoch: '0:0:0',
      openabSessionId: 'oa-shared-1',
      timeZone: 'Europe/London',
      date: '2026-12-14',
    })

    // Owner's own turn keeps the session prefix identical and gets owner's timezone/date incrementally.
    const ownerTurn = await preparePreviewTurn(turnArgs(sessionId), 'req-owner')

    expect(ownerTurn.systemPrompt).toContain('<timezone>Europe/London</timezone>')
    expect(ownerTurn.systemPrompt).toContain('<current_date>2026-12-14</current_date>')
    expect(ownerTurn.message).toContain('<mexerica_client_time_update>')
    expect(ownerTurn.message).toContain('<timezone>America/Sao_Paulo</timezone>')
    expect(ownerTurn.message).toContain('<current_date>2026-12-15</current_date>')
  })

  test('sessionConfigRestoreContext preserves frozen anchor for owner and coordinationOnly (BERGA) sessions', async () => {
    for (const coordinationOnly of [false, true]) {
      const sessionId = `restore-direct-${String(coordinationOnly)}`
      const conversation = seedConversation(sessionId, {
        claudeCodePreview: {
          openabSessionId: `oa-${String(coordinationOnly)}`,
          runtimeUrl: 'wss://runtime.invalid/acp',
        },
        ...(coordinationOnly ? { metadata: { source: BERGA_SOURCE, locale: 'pt-BR' } } : {}),
      })

      setSystemTime(BEFORE_LOCAL_MIDNIGHT)
      const beforeRestore = restoredPromptOf(await sessionConfigRestoreContext(conversation))

      expect(beforeRestore).toContain('<current_date>2026-12-14</current_date>')

      clearPromptCacheTimeMemory()
      setSystemTime(AFTER_LOCAL_MIDNIGHT)
      const afterRestore = restoredPromptOf(await sessionConfigRestoreContext(conversation))

      expect(afterRestore).toBe(beforeRestore)
    }
  })
})

describe('initial absent timezone and transient read errors', () => {
  test('session opened without timezone persists absent anchor and delivers first timezone incrementally', async () => {
    const sessionId = 'absent-initial-tz'

    clearUserTimeZone(OWNER)
    const conversation = seedConversation(sessionId)

    setSystemTime(BEFORE_LOCAL_MIDNIGHT)
    const turn1 = await preparePreviewTurn(turnArgs(sessionId), 'req-no-tz-1')

    expect(turn1.systemPrompt).not.toContain('<mexerica_client_time>')
    expect(turn1.message).not.toContain('<mexerica_client_time_update>')
    expect(conversation.mexericaPromptCacheTime).toEqual({
      epoch: '0:0:0',
      timeZone: null,
      date: null,
    })

    // User configures a timezone mid-session: prefix stays identical and turn introduces it incrementally.
    seedUserTimeZone('America/Sao_Paulo', OWNER)
    const turn2 = await preparePreviewTurn(turnArgs(sessionId), 'req-tz-added-2')

    expect(turn2.systemPrompt).toBe(turn1.systemPrompt)
    expect(turn2.systemPrompt).not.toContain('<mexerica_client_time>')
    expect(turn2.message).toContain('<mexerica_client_time_update>')
    expect(turn2.message).toContain('<timezone>America/Sao_Paulo</timezone>')
    expect(turn2.message).toContain('<current_date>2026-12-14</current_date>')
  })

  test('transient read failures never persist a bogus absent anchor or wipe a stored anchor', async () => {
    const sessionId = 'transient-read-failure'
    const conversation = seedConversation(sessionId)

    // Failure reading briefPreferences on turn 1 must NOT persist timeZone: null.
    failCollection = 'mexerica_berga_brief_preferences'
    const failedTurn1 = await resolvePromptCacheTime({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      now: BEFORE_LOCAL_MIDNIGHT,
    })

    expect(failedTurn1.anchor).toBeNull()
    expect(conversation.mexericaPromptCacheTime).toBeUndefined()

    // Once DB recovers, turn 1 anchors normally.
    failCollection = null
    const anchored = await resolvePromptCacheTime({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      now: BEFORE_LOCAL_MIDNIGHT,
    })

    expect(anchored.anchor?.date).toBe('2026-12-14')

    // Transient briefPreferences error after midnight preserves stored anchor and still emits rollover update.
    failCollection = 'mexerica_berga_brief_preferences'
    const duringTzOutage = await resolvePromptCacheTime({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      now: AFTER_LOCAL_MIDNIGHT,
    })

    expect(duringTzOutage.systemBlock).toBe(anchored.systemBlock)
    expect(duringTzOutage.turnUpdate).toContain('<current_date>2026-12-15</current_date>')
    expect(conversation.mexericaPromptCacheTime?.date).toBe('2026-12-14')

    // Warm replica with cached anchor during agent_conversations outage reuses cache and never wipes DB.
    failCollection = 'agent_conversations'
    const duringConvOutage = await resolvePromptCacheTime({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      now: AFTER_LOCAL_MIDNIGHT,
    })

    expect(duringConvOutage.systemBlock).toBe(anchored.systemBlock)
    expect(duringConvOutage.turnUpdate).toContain('<current_date>2026-12-15</current_date>')
    expect(conversation.mexericaPromptCacheTime?.date).toBe('2026-12-14')
  })

  test('cold replica read failure never fabricates today into systemPrompt or oscillates prefix', async () => {
    const sessionId = 'cold-replica-outage'
    const conversation = seedConversation(sessionId)

    // Day 1 anchors on pod A and finishes cleanly.
    setSystemTime(BEFORE_LOCAL_MIDNIGHT)
    const day1 = await preparePreviewTurn(turnArgs(sessionId), 'req-day1')

    expect(day1.systemPrompt).toContain('<current_date>2026-12-14</current_date>')
    await day1.clearActiveTurn()

    // Cold pod B (empty cache) hits transient agent_conversations read error after midnight.
    clearPromptCacheTimeMemory()
    failConversationReads = true
    conversationUpdateCount = 0
    setSystemTime(AFTER_LOCAL_MIDNIGHT)

    await expect(
      resolvePromptCacheTime({
        teamId: TEAM,
        userId: OWNER,
        sessionId,
        now: AFTER_LOCAL_MIDNIGHT,
      }),
    ).rejects.toThrow(PromptCacheTimeReadError)

    await expect(
      buildPreviewSystemPrompt({
        teamId: TEAM,
        userId: OWNER,
        sessionId,
        locale: 'en',
        promptCacheTime: { now: AFTER_LOCAL_MIDNIGHT },
      }),
    ).rejects.toThrow(PromptCacheTimeReadError)

    // preparePreviewTurn propagates retryable 503 PromptCacheTimeReadError without ever writing activeTurnKey.
    const outageError = await preparePreviewTurn(turnArgs(sessionId), 'req-outage').catch(
      (err: unknown) => err,
    )

    expect(outageError).toBeInstanceOf(PromptCacheTimeReadError)
    expect(outageError).toBeInstanceOf(AppError)
    expect((outageError as AppError).status).toBe(503)
    expect((outageError as AppError).code).toBe('prompt_cache_time_unavailable')
    expect(conversationUpdateCount).toBe(0)
    expect(conversation.claudeCodePreviewContext?.activeTurnKey).toBeUndefined()
    expect(conversation.mexericaPromptCacheTime?.date).toBe('2026-12-14')

    // Once DB recovers, pod B reads the exact original day-1 prefix with zero oscillation.
    failConversationReads = false
    const recovered = await preparePreviewTurn(turnArgs(sessionId), 'req-recovered')

    expect(recovered.systemPrompt).toBe(day1.systemPrompt)
    expect(recovered.message).toContain('<current_date>2026-12-15</current_date>')
  })

  test('cold replica read failure before session/new propagates retryable 503 and never dispatches createSession without systemPrompt', async () => {
    const sessionId = 'cold-replica-no-native-session'
    const conversation = seedConversation(sessionId)
    const createSessionCalls: { prompt: string | undefined }[] = []
    const client = fakePreviewClient({
      createSession: (_cwd, _mcp, prompt) => {
        createSessionCalls.push({ prompt })

        return Promise.resolve({ sessionId: 'oa-created' })
      },
    })
    const acquireSpy = spyOn(registry, 'acquire').mockResolvedValue(client)

    try {
      // Cold replica with NO existing native session hits transient conversation read error.
      clearPromptCacheTimeMemory()
      failConversationReads = true
      conversationUpdateCount = 0
      setSystemTime(AFTER_LOCAL_MIDNIGHT)

      const caught = await runClaudeCodePreviewChatTurn(turnArgs(sessionId)).catch(
        (err: unknown) => err,
      )

      expect(caught).toBeInstanceOf(PromptCacheTimeReadError)
      expect(caught).toBeInstanceOf(AppError)
      expect((caught as AppError).status).toBe(503)
      expect((caught as AppError).code).toBe('prompt_cache_time_unavailable')
      expect(agentStreamErrorFrame(caught, undefined)).toMatchObject({
        errorStatus: 503,
        errorCode: 'prompt_cache_time_unavailable',
      })
      expect(createSessionCalls).toHaveLength(0)
      expect(conversationUpdateCount).toBe(0)
      expect(conversation.claudeCodePreview).toBeUndefined()
      expect(conversation.claudeCodePreviewContext?.activeTurnKey).toBeUndefined()

      // Contrast: genuine absence of a conversation doc with healthy DB reads still initializes session/new with systemPrompt.
      failConversationReads = false
      const brandNewId = 'genuinely-absent-conversation'
      const prepared = await preparePreviewTurn(turnArgs(brandNewId), 'req-absent-ok')

      expect(prepared.systemPrompt).toContain('<current_date>2026-12-15</current_date>')
      await attachOpenAbSession(
        client,
        TEAM,
        brandNewId,
        { url: 'wss://runtime.invalid/acp', authKey: 'k', runtimeId: 'rt-1' },
        [],
        prepared.systemPrompt,
        { provider: 'claude-code' },
      )
      expect(createSessionCalls).toHaveLength(1)
      expect(createSessionCalls[0]?.prompt).toBe(prepared.systemPrompt)
    } finally {
      acquireSpy.mockRestore()
    }
  })

  test('conversation read + isBergaSession failure returns retryable 503 without ever writing activeTurnKey or calling session/new', async () => {
    const sessionId = 'classification-read-outage'
    const conversation = seedConversation(sessionId)
    const createSessionCalls: unknown[] = []
    const client = fakePreviewClient({
      createSession: (...args) => {
        createSessionCalls.push(args)

        return Promise.resolve({ sessionId: 'oa-never' })
      },
    })
    const acquireSpy = spyOn(registry, 'acquire').mockResolvedValue(client)

    try {
      clearPromptCacheTimeMemory()
      failCollection = 'agent_conversations'
      conversationUpdateCount = 0
      setSystemTime(AFTER_LOCAL_MIDNIGHT)

      const caught = await runClaudeCodePreviewChatTurn(turnArgs(sessionId)).catch(
        (err: unknown) => err,
      )

      expect(caught).toBeInstanceOf(AppError)
      expect((caught as AppError).status).toBe(503)
      expect((caught as AppError).code).toBe('conversation_read_unavailable')
      expect(agentStreamErrorFrame(caught, undefined)).toMatchObject({
        errorStatus: 503,
        errorCode: 'conversation_read_unavailable',
      })
      expect(conversationUpdateCount).toBe(0)
      expect(conversation.claudeCodePreviewContext?.activeTurnKey).toBeUndefined()
      expect(createSessionCalls).toHaveLength(0)
    } finally {
      acquireSpy.mockRestore()
    }
  })
})

describe('new session, compaction epoch, inner session loss, and atomic renewal', () => {
  test('a new session opens with the current local date and emits no turn update', async () => {
    seedConversation('sess-old')
    seedConversation('sess-new')

    const oldPrompt = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: OWNER,
      sessionId: 'sess-old',
      locale: 'en',
      promptCacheTime: { now: BEFORE_LOCAL_MIDNIGHT },
    })
    const newPrompt = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: OWNER,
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
          userId: OWNER,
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
      userId: OWNER,
      sessionId,
      now: BEFORE_LOCAL_MIDNIGHT,
    })

    expect(initial.anchor?.date).toBe('2026-12-14')

    // Durable compaction bumps compactionMessageCount -> new compaction epoch.
    conversation.compactionMessageCount = 24
    const afterCompaction = await resolvePromptCacheTime({
      teamId: TEAM,
      userId: OWNER,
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
      userId: OWNER,
      sessionId,
      now: nextDay,
    })

    expect(afterHomeEpoch.anchor?.date).toBe('2026-12-16')
    expect(afterHomeEpoch.turnUpdate).toBe('')
  })

  test('atomic forgetConversationPreviewSession ignores stale session ids and renews on matching session', async () => {
    const sessionId = 'atomic-forget'
    const conversation = seedConversation(sessionId, {
      claudeCodePreview: { openabSessionId: 'oa-2', runtimeUrl: 'wss://runtime.invalid/acp' },
    })

    const initial = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: BEFORE_LOCAL_MIDNIGHT },
    })

    expect(initial).toContain('<current_date>2026-12-14</current_date>')

    // Late forget for an older session id must NOT wipe the replacement session or its anchor.
    await forgetConversationPreviewSession(sessionId, TEAM, 'oa-1')
    expect(conversation.claudeCodePreview?.openabSessionId).toBe('oa-2')
    expect(conversation.mexericaPromptCacheTime?.date).toBe('2026-12-14')
    expect(conversation.mexericaPromptCacheEpoch).toBeUndefined()

    // Matching forget atomically clears attachment + anchor and bumps epoch in one update.
    await forgetConversationPreviewSession(sessionId, TEAM, 'oa-2')
    expect(conversation.claudeCodePreview).toBeUndefined()
    expect(conversation.mexericaPromptCacheTime).toBeUndefined()
    expect(conversation.mexericaPromptCacheEpoch).toBe(1)

    const replacement = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: AFTER_LOCAL_MIDNIGHT },
    })

    expect(replacement).toContain('<current_date>2026-12-15</current_date>')
  })

  test('attachOpenAbSession renews anchor atomically when inner session is lost (alive: false)', async () => {
    const sessionId = 'inner-session-lost'
    const endpoint = { url: 'wss://runtime.invalid/acp', authKey: 'k', runtimeId: 'rt-1' }
    const conversation = seedConversation(sessionId, {
      claudeCodePreview: { openabSessionId: 'oa-same-id', runtimeUrl: endpoint.url },
    })

    const before = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: BEFORE_LOCAL_MIDNIGHT },
    })

    expect(before).toContain('<current_date>2026-12-14</current_date>')

    const attached = await attachOpenAbSession(
      fakePreviewClient({ loadSession: () => Promise.resolve({ alive: false }) }),
      TEAM,
      sessionId,
      endpoint,
      [],
      before,
      { provider: 'claude-code' },
    )

    expect(attached.fresh).toBe(true)
    expect(attached.openabSessionId).toBe('oa-same-id')
    expect(conversation.claudeCodePreviewWorkLost?.reason).toBe('session_lost')
    expect(conversation.mexericaPromptCacheTime).toBeUndefined()
    expect(conversation.mexericaPromptCacheEpoch).toBe(1)

    const nextPrompt = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: AFTER_LOCAL_MIDNIGHT },
    })

    expect(nextPrompt).toContain('<current_date>2026-12-15</current_date>')
  })

  test('delayed session_lost notification never invalidates a replacement session anchor', async () => {
    const sessionId = 'delayed-session-lost'
    const conversation = seedConversation(sessionId, {
      claudeCodePreview: {
        openabSessionId: 'oa-replacement',
        runtimeUrl: 'wss://runtime.invalid/acp',
      },
    })

    const anchored = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: AFTER_LOCAL_MIDNIGHT },
    })

    expect(anchored).toContain('<current_date>2026-12-15</current_date>')
    expect(conversation.mexericaPromptCacheTime?.openabSessionId).toBe('oa-replacement')

    // Delayed markBackgroundWorkLost for the old session id must NOT wipe the replacement anchor.
    await markBackgroundWorkLost(
      {
        conversationId: sessionId,
        teamId: TEAM,
        openabSessionId: 'oa-stale',
      } as TeamSession,
      'session_lost',
      0,
    )
    expect(conversation.mexericaPromptCacheTime?.openabSessionId).toBe('oa-replacement')
    expect(conversation.mexericaPromptCacheTime?.date).toBe('2026-12-15')
    expect(conversation.mexericaPromptCacheEpoch).toBeUndefined()

    // Calling markConversationWorkLost without an observed openabSessionId or generation never wipes the anchor.
    await markConversationWorkLost(sessionId, TEAM, 'session_lost')
    await markConversationWorkLost(sessionId, TEAM, 'session_lost', 'oa-replacement')
    expect(conversation.mexericaPromptCacheTime?.openabSessionId).toBe('oa-replacement')
    expect(conversation.mexericaPromptCacheTime?.date).toBe('2026-12-15')
    expect(conversation.mexericaPromptCacheEpoch).toBeUndefined()

    // Matching markBackgroundWorkLost for the live session and observed generation atomically invalidates its anchor.
    await markBackgroundWorkLost(
      {
        conversationId: sessionId,
        teamId: TEAM,
        openabSessionId: 'oa-replacement',
      } as TeamSession,
      'session_lost',
      0,
    )
    expect(conversation.mexericaPromptCacheTime).toBeUndefined()
    expect(conversation.mexericaPromptCacheEpoch).toBe(1)
  })

  test('reused openabSessionId across generations rejects delayed session_lost from an older generation', async () => {
    const sessionId = 'reused-openab-id-generations'
    const endpoint = { url: 'wss://runtime.invalid/acp', authKey: 'k', runtimeId: 'rt-1' }
    const conversation = seedConversation(sessionId, {
      claudeCodePreview: { openabSessionId: 'oa-reused', runtimeUrl: endpoint.url },
    })

    // Generation 0 anchors on day 1 with openabSessionId 'oa-reused'.
    const gen0Prompt = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: BEFORE_LOCAL_MIDNIGHT },
    })

    expect(gen0Prompt).toContain('<current_date>2026-12-14</current_date>')
    expect(conversation.mexericaPromptCacheTime?.epoch).toBe('0:0:0')

    // Pod B starts attachOpenAbSession during generation 0, then its loadSession answer is delayed.
    let markDelayedLoadEntered:
      ((resolver: (value: { alive: boolean }) => void) => void) | undefined
    const delayedLoadEntered = new Promise<(value: { alive: boolean }) => void>((resolve) => {
      markDelayedLoadEntered = resolve
    })
    const delayedAttach = attachOpenAbSession(
      fakePreviewClient({
        loadSession: () =>
          new Promise<{ alive: boolean }>((resolve) => {
            markDelayedLoadEntered?.(resolve)
          }),
      }),
      TEAM,
      sessionId,
      endpoint,
      [],
      gen0Prompt,
      { provider: 'claude-code' },
    )

    // Wait until delayedAttach has read generation 0 and entered loadSession.
    const resolveDelayedLoad = await delayedLoadEntered

    // Meanwhile Pod A observes alive: false on generation 0, advancing generation to 1 with the SAME openabSessionId.
    await attachOpenAbSession(
      fakePreviewClient({ loadSession: () => Promise.resolve({ alive: false }) }),
      TEAM,
      sessionId,
      endpoint,
      [],
      gen0Prompt,
      { provider: 'claude-code' },
    )
    expect(conversation.mexericaPromptCacheEpoch).toBe(1)
    expect(conversation.mexericaPromptCacheTime).toBeUndefined()

    // Next turn recreates the anchor in generation 1 on day 2 keeping the SAME openabSessionId.
    const gen1Prompt = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: AFTER_LOCAL_MIDNIGHT },
    })

    expect(gen1Prompt).toContain('<current_date>2026-12-15</current_date>')
    expect(conversation.mexericaPromptCacheTime).toMatchObject({
      epoch: '0:0:1',
      openabSessionId: 'oa-reused',
      date: '2026-12-15',
    })

    // Now Pod B's delayed alive: false from generation 0 completes: must NOT wipe generation 1's anchor!
    resolveDelayedLoad({ alive: false })
    await delayedAttach
    await markBackgroundWorkLost(
      { conversationId: sessionId, teamId: TEAM, openabSessionId: 'oa-reused' } as TeamSession,
      'session_lost',
      0,
    )
    expect(conversation.mexericaPromptCacheEpoch).toBe(1)
    expect(conversation.mexericaPromptCacheTime).toMatchObject({
      epoch: '0:0:1',
      openabSessionId: 'oa-reused',
      date: '2026-12-15',
    })

    // A genuine session_lost observing generation 1 DOES invalidate generation 1 and advance to generation 2.
    await markBackgroundWorkLost(
      { conversationId: sessionId, teamId: TEAM, openabSessionId: 'oa-reused' } as TeamSession,
      'session_lost',
      1,
    )
    expect(conversation.mexericaPromptCacheEpoch).toBe(2)
    expect(conversation.mexericaPromptCacheTime).toBeUndefined()
  })

  test('explicit renewal via renewPromptCacheTimeAnchor, renew flag, and explicit epoch re-anchors to current date', async () => {
    const sessionId = 'explicit-renew'
    const conversation = seedConversation(sessionId, {
      claudeCodePreview: { openabSessionId: 'oa-1', runtimeUrl: 'wss://runtime.invalid/acp' },
    })

    const initial = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: BEFORE_LOCAL_MIDNIGHT },
    })

    expect(initial).toContain('<current_date>2026-12-14</current_date>')

    await renewPromptCacheTimeAnchor({ sessionId, teamId: TEAM })
    expect(conversation.mexericaPromptCacheEpoch).toBe(1)

    const renewed = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: AFTER_LOCAL_MIDNIGHT },
    })

    expect(renewed).toContain('<current_date>2026-12-15</current_date>')

    const threeDaysLater = new Date('2026-12-18T04:00:00Z')
    const forced = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: threeDaysLater, renew: true },
    })

    expect(forced).toContain('<current_date>2026-12-18</current_date>')

    const fourDaysLater = new Date('2026-12-19T04:00:00Z')
    const nextEpoch = await buildPreviewSystemPrompt({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      locale: 'en',
      promptCacheTime: { now: fourDaysLater, epoch: 'compaction-2' },
    })

    expect(nextEpoch).toContain('<current_date>2026-12-19</current_date>')
  })

  test('mexerica-engine skips client time updates', async () => {
    const sessionId = 'engine-session'

    seedConversation(sessionId)
    await resolvePromptCacheTime({
      teamId: TEAM,
      userId: OWNER,
      sessionId,
      now: BEFORE_LOCAL_MIDNIGHT,
    })

    const result = await withClientTimeUpdate(
      {
        teamId: TEAM,
        userId: OWNER,
        sessionId,
        provider: 'mexerica-engine',
        promptCacheTime: { now: AFTER_LOCAL_MIDNIGHT },
      },
      'Keep me',
    )

    expect(result).toBe('Keep me')
  })
})
