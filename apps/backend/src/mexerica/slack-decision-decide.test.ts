import { beforeEach, describe, expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useSlackAgentBot } from '@/lib/test/doubles/slack-agent-bot'
import { useSlackApi } from '@/lib/test/doubles/slack-api'
import { useSlackInstallations } from '@/lib/test/doubles/slack-installations'

import type { AgentConversation } from '@/lib/agent/db'
import type * as dbActual from '@/lib/db'
import type { SlackAgentThread, SlackUserMapping } from '@/lib/slack/agent-bot'

const WORKSPACE = 'T1'
const CHANNEL = 'C1'
const MESSAGE_TS = '1700000001.000100'
const THREAD_TS = '1700000000.000001'
const TEAM = '64b5f1c2e4b0a1d2c3e4f5a6'
const OWNER_ID = '62e6289482f5f9d9408f1a79'
const TEAMMATE_ID = '69f3f2cb3a343b67cf568765'
const OUTSIDER_ID = '69f3f2cb3a343b67cf568999'
const SLACK_USER = 'USLACK1'
const SESSION = 'session-decision-1'

type SlackUpdateCall = {
  token: string
  channel: string
  ts: string
  text: string
  blocks?: unknown[]
}
type SlackEphemeralCall = {
  token: string
  channel: string
  user: string
  text: string
  threadTs?: string
}

const updates: SlackUpdateCall[] = []
const ephemerals: SlackEphemeralCall[] = []
const responseUrls: Record<string, unknown>[] = []
const wokenTurns: { session: string; text: string; answers?: Record<string, unknown> }[] = []

let activeThread: SlackAgentThread | null = null
let activeMapping: SlackUserMapping | null = null
let activeConversation: AgentConversation | null = null
let teamMembers = new Set<string>([OWNER_ID, TEAMMATE_ID])
let dbMatchCount = 1
let failSlackUpdate = false

function makeThread(extra: Partial<SlackAgentThread> = {}): SlackAgentThread {
  return {
    slackWorkspaceId: WORKSPACE,
    slackChannelId: CHANNEL,
    slackThreadTs: THREAD_TS,
    teamId: TEAM,
    agentUserId: OWNER_ID,
    sessionId: SESSION,
    createdBySlackUserId: SLACK_USER,
    origin: 'slack',
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...extra,
  }
}

function makeMapping(userId: string): SlackUserMapping {
  return {
    slackWorkspaceId: WORKSPACE,
    slackUserId: SLACK_USER,
    teamId: TEAM,
    nuphosUserId: userId,
    enabled: true,
    createdBy: 'auto:slack-email',
    createdAt: new Date(),
    updatedAt: new Date(),
  }
}

function makeConversation(extra: Partial<AgentConversation> = {}): AgentConversation {
  return {
    sessionId: SESSION,
    userId: OWNER_ID,
    teamId: TEAM,
    title: 'Deploy Bot',
    firstMessage: 'Deploy release',
    messageCount: 2,
    generalAccess: 'none',
    participantIds: [TEAMMATE_ID],
    createdAt: new Date(),
    lastActiveAt: new Date(),
    inputRequests: [
      {
        id: 'req-1',
        category: 'preference',
        question: 'Which environment?',
        options: ['Staging', 'Production <@U999>'],
        askedAt: new Date(),
        status: 'open',
        slackMessages: [{ workspaceId: WORKSPACE, channel: CHANNEL, ts: MESSAGE_TS }],
      },
    ],
    ...extra,
  } as AgentConversation
}

useDb({
  db: (() => ({
    collection: (name: string) => ({
      findOne: async (filter: Record<string, unknown>) => {
        if (name === 'users')
          return {
            _id: filter._id,
            name: 'Ana Silva',
            username: 'ana',
            email: 'ana@mexerica.test',
            createdAt: new Date(),
            updatedAt: new Date(),
          }
        if (!activeConversation) return null
        if ('inputRequests.id' in filter) {
          const found = activeConversation.inputRequests?.find(
            (entry) => entry.id === filter['inputRequests.id'],
          )

          return found ? { inputRequests: [found] } : null
        }

        return activeConversation
      },
      updateOne: async (_filter: Record<string, unknown>, update: Record<string, unknown>) => {
        if (dbMatchCount === 0) return { matchedCount: 0 }
        const pulled = (update.$pull as { inputRequests?: { id: string } } | undefined)
          ?.inputRequests?.id

        if (pulled && activeConversation?.inputRequests) {
          activeConversation.inputRequests = activeConversation.inputRequests.filter(
            (entry) => entry.id !== pulled,
          )
        }

        return { matchedCount: dbMatchCount }
      },
      find: () => ({ toArray: async () => [] }),
    }),
  })) as unknown as typeof dbActual.db,
})
useIdentity({
  getTeamMembership: async (userId, teamId) =>
    teamId === TEAM && teamMembers.has(userId) ? ({ role: 'MEMBER' } as never) : null,
  getTeamMembers: async () => [],
})
useAgentDb({
  getConversationBySessionId: async () => activeConversation,
  appendConversationMessages: async () => true,
  bumpConversationActivity: async () => {},
})
useConversationTurn({
  startConversationTurn: async (data, _target, text) => {
    wokenTurns.push({ session: data.targetSessionId, text, answers: data.answers })

    return { status: 'started' as const, run: Promise.resolve(undefined) }
  },
})
useSlackInstallations({
  resolveSlackBotForWorkspace: async () => ({
    botToken: 'xoxb-test',
    botUserId: 'UBOT',
    nuphosTeamId: TEAM,
    binding: null,
  }),
})
useSlackAgentBot({
  getSlackAgentThreadBySessionId: async () => activeThread,
  getSlackUserMapping: async () => activeMapping,
})
useSlackApi({
  slackApiGet: async () => ({ ok: true, user: {} }),
  postSlackEphemeral: async (args) => {
    ephemerals.push(args)

    return { ok: true }
  },
  postSlackResponseUrl: async (_url, body) => {
    responseUrls.push(body)
  },
  updateSlackMessage: async (args) => {
    if (failSlackUpdate) throw new Error('slack chat.update failed')
    updates.push(args)

    return { ok: true }
  },
})

const { answerDecision, dismissDecision } = await import('@/lib/agent/decision-answer')
const { encodeDecisionChoiceValue } = await import('./slack-decision-cards')
const { handleDecisionChoiceInteraction } = await import('./slack-decision-decide')

async function flushMicrotasks(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 10))
}

beforeEach(() => {
  updates.length = 0
  ephemerals.length = 0
  responseUrls.length = 0
  wokenTurns.length = 0
  activeThread = makeThread()
  activeMapping = makeMapping(OWNER_ID)
  activeConversation = makeConversation()
  teamMembers = new Set([OWNER_ID, TEAMMATE_ID])
  dbMatchCount = 1
  failSlackUpdate = false
})

describe('handleDecisionChoiceInteraction', () => {
  test('authorized owner answers inline in Slack and updates the card via chat.update', async () => {
    await handleDecisionChoiceInteraction({
      slackWorkspaceId: WORKSPACE,
      slackUserId: SLACK_USER,
      value: encodeDecisionChoiceValue({ sessionId: SESSION, requestId: 'req-1', optionIndex: 1 }),
      responseUrl: 'https://hooks.slack.test/resp',
      channelId: CHANNEL,
      messageTs: MESSAGE_TS,
      threadTs: THREAD_TS,
    })
    await flushMicrotasks()

    expect(wokenTurns).toHaveLength(1)
    expect(wokenTurns[0]?.text).toContain('- Which environment? → Production <@U999>')
    expect(ephemerals).toEqual([])
    expect(updates).toHaveLength(1)
    expect(updates[0]).toMatchObject({
      token: 'xoxb-test',
      channel: CHANNEL,
      ts: MESSAGE_TS,
    })
    const serializedBlocks = JSON.stringify(updates[0]?.blocks)

    expect(serializedBlocks).toContain(
      `✓ Answered in Slack by <@${SLACK_USER}>: Production &lt;@U999&gt;`,
    )
    expect(serializedBlocks).not.toContain('Answered in Mexerica')
    expect(serializedBlocks).not.toContain('"actions"')
  })

  test('authorized teammate can answer a preference decision, but not an owner-only approval', async () => {
    activeMapping = makeMapping(TEAMMATE_ID)

    await handleDecisionChoiceInteraction({
      slackWorkspaceId: WORKSPACE,
      slackUserId: SLACK_USER,
      value: encodeDecisionChoiceValue({ sessionId: SESSION, requestId: 'req-1', optionIndex: 0 }),
      channelId: CHANNEL,
      messageTs: MESSAGE_TS,
      threadTs: THREAD_TS,
    })

    expect(wokenTurns).toHaveLength(1)
    expect(wokenTurns[0]?.text).toContain('- Which environment? → Staging')

    wokenTurns.length = 0
    updates.length = 0
    activeConversation = makeConversation({
      inputRequests: [
        {
          id: 'req-approval',
          category: 'approval',
          question: 'Delete prod bucket?',
          options: ['Approve', 'Cancel'],
          askedAt: new Date(),
          status: 'open',
        },
      ],
    })

    await handleDecisionChoiceInteraction({
      slackWorkspaceId: WORKSPACE,
      slackUserId: SLACK_USER,
      value: encodeDecisionChoiceValue({
        sessionId: SESSION,
        requestId: 'req-approval',
        optionIndex: 0,
      }),
      channelId: CHANNEL,
      messageTs: MESSAGE_TS,
      threadTs: THREAD_TS,
    })

    expect(wokenTurns).toEqual([])
    expect(updates).toEqual([])
    expect(ephemerals[0]?.text).toContain('Only the conversation owner')
  })

  test('rejects unlinked Slack user with an ephemeral error and leaves the decision open', async () => {
    activeMapping = null

    await handleDecisionChoiceInteraction({
      slackWorkspaceId: WORKSPACE,
      slackUserId: SLACK_USER,
      value: encodeDecisionChoiceValue({ sessionId: SESSION, requestId: 'req-1', optionIndex: 0 }),
      channelId: CHANNEL,
      messageTs: MESSAGE_TS,
      threadTs: THREAD_TS,
    })

    expect(wokenTurns).toEqual([])
    expect(updates).toEqual([])
    expect(ephemerals).toHaveLength(1)
    expect(ephemerals[0]?.text).toContain('Link your Slack account')
    expect(activeConversation?.inputRequests).toHaveLength(1)
  })

  test('rejects unauthorized user without reply access to a private conversation', async () => {
    teamMembers.add(OUTSIDER_ID)
    activeMapping = makeMapping(OUTSIDER_ID)

    await handleDecisionChoiceInteraction({
      slackWorkspaceId: WORKSPACE,
      slackUserId: SLACK_USER,
      value: encodeDecisionChoiceValue({ sessionId: SESSION, requestId: 'req-1', optionIndex: 0 }),
      channelId: CHANNEL,
      messageTs: MESSAGE_TS,
      threadTs: THREAD_TS,
    })

    expect(wokenTurns).toEqual([])
    expect(updates).toEqual([])
    expect(ephemerals[0]?.text).toContain('do not have permission')
    expect(activeConversation?.inputRequests).toHaveLength(1)
  })

  test('rejects cross-workspace or malformed clicks without disclosing decision state', async () => {
    activeThread = makeThread({ slackWorkspaceId: 'T_OTHER' })

    await handleDecisionChoiceInteraction({
      slackWorkspaceId: WORKSPACE,
      slackUserId: SLACK_USER,
      value: encodeDecisionChoiceValue({ sessionId: SESSION, requestId: 'req-1', optionIndex: 0 }),
      channelId: CHANNEL,
      messageTs: MESSAGE_TS,
      threadTs: THREAD_TS,
    })
    expect(ephemerals[0]?.text).toContain('no longer belongs')

    await handleDecisionChoiceInteraction({
      slackWorkspaceId: WORKSPACE,
      slackUserId: SLACK_USER,
      value: '{bad-json',
      responseUrl: 'https://hooks.slack.test/resp',
    })
    expect(responseUrls[0]).toMatchObject({
      response_type: 'ephemeral',
      text: 'This decision button is malformed.',
    })
    expect(wokenTurns).toEqual([])
  })

  test('reconciles dead Slack buttons when card was already answered or withdrawn in Mexerica', async () => {
    activeConversation = makeConversation({
      inputRequests: [],
      closedInputRequests: [{ id: 'req-1', question: 'Which environment?', outcome: 'answered' }],
    })

    await handleDecisionChoiceInteraction({
      slackWorkspaceId: WORKSPACE,
      slackUserId: SLACK_USER,
      value: encodeDecisionChoiceValue({ sessionId: SESSION, requestId: 'req-1', optionIndex: 0 }),
      channelId: CHANNEL,
      messageTs: MESSAGE_TS,
      threadTs: THREAD_TS,
    })

    expect(wokenTurns).toEqual([])
    expect(updates).toHaveLength(1)
    expect(updates[0]?.text).toBe('✓ Answered in Mexerica')
    expect(JSON.stringify(updates[0]?.blocks)).not.toContain('"actions"')
    expect(ephemerals[0]?.text).toContain('already answered')

    updates.length = 0
    ephemerals.length = 0
    activeConversation = makeConversation({
      inputRequests: [],
      closedInputRequests: [{ id: 'req-1', question: 'Which environment?', outcome: 'withdrawn' }],
    })

    await handleDecisionChoiceInteraction({
      slackWorkspaceId: WORKSPACE,
      slackUserId: SLACK_USER,
      value: encodeDecisionChoiceValue({ sessionId: SESSION, requestId: 'req-1', optionIndex: 0 }),
      channelId: CHANNEL,
      messageTs: MESSAGE_TS,
      threadTs: THREAD_TS,
    })

    expect(updates[0]?.text).toBe('Withdrawn in Mexerica')
    expect(ephemerals[0]?.text).toContain('withdrawn or expired')
  })

  test('reconciles Slack card when losing a concurrent answer race', async () => {
    dbMatchCount = 0

    await handleDecisionChoiceInteraction({
      slackWorkspaceId: WORKSPACE,
      slackUserId: SLACK_USER,
      value: encodeDecisionChoiceValue({ sessionId: SESSION, requestId: 'req-1', optionIndex: 0 }),
      channelId: CHANNEL,
      messageTs: MESSAGE_TS,
      threadTs: THREAD_TS,
    })

    expect(wokenTurns).toEqual([])
    expect(updates).toHaveLength(1)
    expect(updates[0]?.text).toBe('✓ Answered in Mexerica')
    expect(ephemerals[0]?.text).toContain('already answered')
  })

  test('reconciles expired decisions and rejects forged clicks on non-inline cards', async () => {
    activeConversation = makeConversation({
      inputRequests: [
        {
          id: 'req-expired',
          category: 'preference',
          question: 'Expired?',
          options: ['Yes', 'No'],
          askedAt: new Date(Date.now() - 120_000),
          expiresAt: new Date(Date.now() - 60_000),
          status: 'open',
        },
        {
          id: 'req-multi',
          category: 'preference',
          question: 'Pick many',
          options: ['A', 'B'],
          multiSelect: true,
          askedAt: new Date(),
          status: 'open',
        },
      ],
    })

    await handleDecisionChoiceInteraction({
      slackWorkspaceId: WORKSPACE,
      slackUserId: SLACK_USER,
      value: encodeDecisionChoiceValue({
        sessionId: SESSION,
        requestId: 'req-expired',
        optionIndex: 0,
      }),
      channelId: CHANNEL,
      messageTs: MESSAGE_TS,
      threadTs: THREAD_TS,
    })

    expect(wokenTurns).toEqual([])
    expect(updates[0]?.text).toBe('Withdrawn in Mexerica')
    expect(ephemerals[0]?.text).toContain('expired')

    updates.length = 0
    ephemerals.length = 0
    await handleDecisionChoiceInteraction({
      slackWorkspaceId: WORKSPACE,
      slackUserId: SLACK_USER,
      value: encodeDecisionChoiceValue({
        sessionId: SESSION,
        requestId: 'req-multi',
        optionIndex: 0,
      }),
      channelId: CHANNEL,
      messageTs: MESSAGE_TS,
      threadTs: THREAD_TS,
    })

    expect(wokenTurns).toEqual([])
    expect(updates).toEqual([])
    expect(ephemerals[0]?.text).toContain('Mexerica app')
  })

  test('falls back to response_url replacement if chat.update fails after recording the answer', async () => {
    failSlackUpdate = true

    await handleDecisionChoiceInteraction({
      slackWorkspaceId: WORKSPACE,
      slackUserId: SLACK_USER,
      value: encodeDecisionChoiceValue({ sessionId: SESSION, requestId: 'req-1', optionIndex: 0 }),
      responseUrl: 'https://hooks.slack.test/resp',
      channelId: CHANNEL,
      messageTs: MESSAGE_TS,
      threadTs: THREAD_TS,
    })

    expect(wokenTurns).toHaveLength(1)
    expect(responseUrls).toHaveLength(1)
    expect(responseUrls[0]).toMatchObject({
      replace_original: true,
      text: '✓ Answered in Slack: Staging',
    })
  })
})

describe('bidirectional reconciliation from Mexerica decision-answer', () => {
  test('answerDecision reconciles recorded Slack card via non-blocking chat.update', async () => {
    await answerDecision({
      conversation: makeConversation(),
      requestId: 'req-1',
      answer: { choices: ['Staging'] },
      actor: { id: OWNER_ID, displayName: 'Ana Silva' },
      teamId: TEAM,
    })
    await flushMicrotasks()

    expect(wokenTurns).toHaveLength(1)
    expect(updates).toHaveLength(1)
    expect(updates[0]).toMatchObject({
      token: 'xoxb-test',
      channel: CHANNEL,
      ts: MESSAGE_TS,
      text: '✓ Answered in Mexerica',
    })
    expect(JSON.stringify(updates[0]?.blocks)).not.toContain('"actions"')
  })

  test('dismissDecision reconciles recorded Slack card with Dismissed in Mexerica and survives Slack failures', async () => {
    await dismissDecision({
      conversation: makeConversation(),
      requestId: 'req-1',
      actor: { id: OWNER_ID, displayName: 'Ana Silva' },
      teamId: TEAM,
    })
    await flushMicrotasks()

    expect(updates).toHaveLength(1)
    expect(updates[0]?.text).toBe('Dismissed in Mexerica')

    updates.length = 0
    failSlackUpdate = true
    activeConversation = makeConversation()
    await answerDecision({
      conversation: activeConversation,
      requestId: 'req-1',
      answer: { choices: ['Staging'] },
      actor: { id: OWNER_ID, displayName: 'Ana Silva' },
      teamId: TEAM,
    })
    await flushMicrotasks()

    expect(wokenTurns).toHaveLength(2)
    expect(updates).toEqual([])
  })
})
