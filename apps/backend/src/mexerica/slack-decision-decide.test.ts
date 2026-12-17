import { beforeEach, describe, expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useSlackAgentBot } from '@/lib/test/doubles/slack-agent-bot'
import { useSlackApi } from '@/lib/test/doubles/slack-api'
import { useSlackInstallations } from '@/lib/test/doubles/slack-installations'

import type { AgentConversation } from '@/lib/agent/db'
import type { SlackAgentThread, SlackChannelMapping, SlackUserMapping } from '@/lib/slack/agent-bot'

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
let autoLinkCalls = 0

let activeThread: SlackAgentThread | null = null
let activeBotTeamId = TEAM
let activeChannelGrant: SlackChannelMapping | null = null
let activeMapping: SlackUserMapping | null = null
let anyMapping: SlackUserMapping | null = null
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

function makeMapping(userId: string, enabled = true): SlackUserMapping {
  return {
    slackWorkspaceId: WORKSPACE,
    slackUserId: SLACK_USER,
    teamId: TEAM,
    nuphosUserId: userId,
    enabled,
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
        options: ['Staging', 'Production <@U999> & <!here>'],
        askedAt: new Date(),
        status: 'open',
        revision: 0,
        slackMessages: [
          { workspaceId: WORKSPACE, channel: CHANNEL, ts: MESSAGE_TS, threadTs: THREAD_TS },
        ],
      },
    ],
    ...extra,
  } as AgentConversation
}

function matchesElemMatch(entry: Record<string, unknown>, elem: Record<string, unknown>): boolean {
  if (elem.id !== undefined && entry.id !== elem.id) return false
  if (elem.status !== undefined && entry.status !== elem.status) return false
  if (elem.revision !== undefined && entry.revision !== elem.revision) return false
  if (Array.isArray(elem.$or)) {
    const rev = entry.revision

    if (rev !== 0 && rev !== undefined) return false
  }

  return true
}

function matchesConversationFilter(
  doc: AgentConversation,
  filter: Record<string, unknown>,
): boolean {
  const archivedFilter = filter.archivedAt as { $exists?: boolean } | undefined

  if (archivedFilter?.$exists === false && doc.archivedAt) return false
  if (
    typeof filter['inputRequests.id'] === 'string' &&
    !doc.inputRequests?.some((entry) => entry.id === filter['inputRequests.id'])
  ) {
    return false
  }
  const elem = (filter.inputRequests as { $elemMatch?: Record<string, unknown> } | undefined)
    ?.$elemMatch

  if (elem) {
    return Boolean(
      doc.inputRequests?.some((entry) =>
        matchesElemMatch(entry as unknown as Record<string, unknown>, elem),
      ),
    )
  }

  return true
}

useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: (filter: Record<string, unknown>) => {
        if (name === 'users') {
          return Promise.resolve({
            _id: filter._id,
            name: 'Ana Silva',
            username: 'ana',
            email: 'ana@mexerica.test',
            createdAt: new Date(),
            updatedAt: new Date(),
          })
        }
        if (!activeConversation || !matchesConversationFilter(activeConversation, filter))
          return Promise.resolve(null)

        return Promise.resolve(activeConversation)
      },
      updateOne: (filter: Record<string, unknown>, update: Record<string, unknown>) => {
        if (
          dbMatchCount === 0 ||
          !activeConversation ||
          !matchesConversationFilter(activeConversation, filter)
        ) {
          return Promise.resolve({ matchedCount: 0 })
        }
        const pulled = (update.$pull as { inputRequests?: { id: string } } | undefined)
          ?.inputRequests?.id
        const pushedClosed = (
          update.$push as { closedInputRequests?: { $each: unknown[] } } | undefined
        )?.closedInputRequests?.$each

        if (pulled && activeConversation.inputRequests) {
          activeConversation.inputRequests = activeConversation.inputRequests.filter(
            (entry) => entry.id !== pulled,
          )
        }
        if (pushedClosed) {
          activeConversation.closedInputRequests = [
            ...(activeConversation.closedInputRequests ?? []),
            ...(pushedClosed as NonNullable<AgentConversation['closedInputRequests']>),
          ]
        }

        return Promise.resolve({ matchedCount: dbMatchCount })
      },
      find: () => ({
        toArray: () => Promise.resolve(activeConversation ? [activeConversation] : []),
      }),
    }),
  }),
})
useIdentity({
  getTeamMembership: (userId, teamId) =>
    Promise.resolve(
      teamId === TEAM && teamMembers.has(userId) ? ({ role: 'MEMBER' } as never) : null,
    ),
  getTeamMembers: () =>
    Promise.resolve([{ id: OWNER_ID, email: 'ana@mexerica.test', role: 'MEMBER' }] as never),
})
useAgentDb({
  getConversationBySessionId: () => Promise.resolve(activeConversation),
  appendConversationMessages: () => Promise.resolve(true),
  bumpConversationActivity: () => Promise.resolve(),
})
useConversationTurn({
  startConversationTurn: (data, _target, text) => {
    wokenTurns.push({ session: data.targetSessionId, text, answers: data.answers })

    return Promise.resolve({ status: 'started' as const, run: Promise.resolve(undefined) })
  },
})
useSlackInstallations({
  resolveSlackBotForWorkspace: () =>
    Promise.resolve({
      botToken: 'xoxb-test',
      botUserId: 'UBOT',
      nuphosTeamId: activeBotTeamId,
      binding: null,
    }),
})
useSlackAgentBot({
  getSlackAgentThreadBySessionId: () => Promise.resolve(activeThread),
  getSlackChannelMapping: () => Promise.resolve(activeChannelGrant),
  getSlackUserMapping: () => Promise.resolve(activeMapping),
  getAnySlackUserMapping: () => Promise.resolve(anyMapping),
  upsertSlackUserMapping: (args) => {
    autoLinkCalls++

    return Promise.resolve(makeMapping(args.nuphosUserId, true))
  },
})
useSlackApi({
  slackApiGet: () =>
    Promise.resolve({ ok: true, user: { profile: { email: 'ana@mexerica.test' } } }),
  postSlackEphemeral: (args) => {
    ephemerals.push(args)

    return Promise.resolve({ ok: true })
  },
  postSlackResponseUrl: (_url, body) => {
    responseUrls.push(body)

    return Promise.resolve()
  },
  updateSlackMessage: (args) => {
    if (failSlackUpdate) return Promise.reject(new Error('slack chat.update failed'))
    updates.push(args)

    return Promise.resolve({ ok: true })
  },
})

const { answerDecision, dismissDecision } = await import('@/lib/agent/decision-answer')
const { withdrawExpiredInputRequests, withdrawInputRequest } =
  await import('@/lib/agent/db/pending-decision')
const { resolveByReply } = await import('@/mexerica/chat-connect-reply')
const { DECISION_CHOICE_ACTION_PREFIX, encodeDecisionChoiceValue, parseDecisionChoiceValue } =
  await import('./slack-decision-cards')
const { handleDecisionChoiceInteraction } = await import('./slack-decision-decide')

async function flushMicrotasks(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 10))
}

function clickPayload(
  overrides: {
    sessionId?: string
    requestId?: string
    optionIndex?: number
    revision?: number
    actionId?: string
    channelId?: string
    messageTs?: string
    threadTs?: string
    slackWorkspaceId?: string
    slackUserId?: string
    responseUrl?: string
  } = {},
) {
  const optionIndex = overrides.optionIndex ?? 0

  return {
    slackWorkspaceId: overrides.slackWorkspaceId ?? WORKSPACE,
    slackUserId: overrides.slackUserId ?? SLACK_USER,
    actionId: overrides.actionId ?? `${DECISION_CHOICE_ACTION_PREFIX}${String(optionIndex)}`,
    value: encodeDecisionChoiceValue({
      sessionId: overrides.sessionId ?? SESSION,
      requestId: overrides.requestId ?? 'req-1',
      optionIndex,
      revision: overrides.revision ?? 0,
    }),
    responseUrl: overrides.responseUrl ?? 'https://hooks.slack.test/resp',
    channelId: 'channelId' in overrides ? overrides.channelId : CHANNEL,
    messageTs: 'messageTs' in overrides ? overrides.messageTs : MESSAGE_TS,
    threadTs: 'threadTs' in overrides ? overrides.threadTs : THREAD_TS,
  }
}

beforeEach(() => {
  updates.length = 0
  ephemerals.length = 0
  responseUrls.length = 0
  wokenTurns.length = 0
  autoLinkCalls = 0
  activeThread = makeThread()
  activeBotTeamId = TEAM
  activeChannelGrant = null
  activeMapping = makeMapping(OWNER_ID, true)
  anyMapping = activeMapping
  activeConversation = makeConversation()
  teamMembers = new Set([OWNER_ID, TEAMMATE_ID])
  dbMatchCount = 1
  failSlackUpdate = false
})

describe('handleDecisionChoiceInteraction security & lifecycle', () => {
  test('authorized owner answers inline and updates card with escaped mrkdwn in blocks and fallback text', async () => {
    await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 1 }))
    await flushMicrotasks()

    expect(wokenTurns).toHaveLength(1)
    expect(wokenTurns[0]?.text).toContain('- Which environment? → Production <@U999> & <!here>')
    expect(ephemerals).toEqual([])
    expect(updates).toHaveLength(1)
    expect(updates[0]?.text).toBe(
      `✓ Answered in Slack by <@${SLACK_USER}>: Production &lt;@U999&gt; &amp; &lt;!here&gt;`,
    )
    expect(updates[0]?.text).not.toContain('<!here>')
    expect(JSON.stringify(updates[0]?.blocks)).toContain(
      `✓ Answered in Slack by <@${SLACK_USER}>: Production &lt;@U999&gt; &amp; &lt;!here&gt;`,
    )
    expect(JSON.stringify(updates[0]?.blocks)).not.toContain('"actions"')
  })

  test('revoking cross-workspace channel grant rejects Slack click fail-closed', async () => {
    activeBotTeamId = 'other-host-team'
    activeChannelGrant = null

    await handleDecisionChoiceInteraction(clickPayload())

    expect(wokenTurns).toEqual([])
    expect(updates).toEqual([])
    expect(ephemerals[0]?.text).toContain('no longer has Slack access')
  })

  test('disabled user mapping is rejected without auto-linking or reactivating it', async () => {
    activeMapping = null
    anyMapping = makeMapping(OWNER_ID, false)

    await handleDecisionChoiceInteraction(clickPayload())

    expect(autoLinkCalls).toBe(0)
    expect(wokenTurns).toEqual([])
    expect(updates).toEqual([])
    expect(ephemerals[0]?.text).toContain('disabled')
  })

  test('sensitive approval decision refuses unlinked user without auto-linking on button click', async () => {
    activeMapping = null
    anyMapping = null
    activeConversation = makeConversation({
      inputRequests: [
        {
          id: 'req-approval',
          category: 'approval',
          question: 'Delete prod bucket?',
          options: ['Approve', 'Cancel'],
          askedAt: new Date(),
          status: 'open',
          slackMessages: [
            { workspaceId: WORKSPACE, channel: CHANNEL, ts: MESSAGE_TS, threadTs: THREAD_TS },
          ],
        },
      ],
    })

    await handleDecisionChoiceInteraction(clickPayload({ requestId: 'req-approval' }))

    expect(autoLinkCalls).toBe(0)
    expect(wokenTurns).toEqual([])
    expect(ephemerals[0]?.text).toContain('Link your Slack account')
  })

  test('stale revision after update_user_decision is refused and refreshes card with updated options', async () => {
    activeConversation = makeConversation({
      inputRequests: [
        {
          id: 'req-1',
          category: 'preference',
          question: 'Updated question?',
          options: ['Cancel', 'Deploy'],
          askedAt: new Date(),
          status: 'open',
          revision: 1,
          slackMessages: [
            { workspaceId: WORKSPACE, channel: CHANNEL, ts: MESSAGE_TS, threadTs: THREAD_TS },
          ],
        },
      ],
    })

    await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 0, revision: 0 }))

    expect(wokenTurns).toEqual([])
    expect(updates).toHaveLength(1)
    const refreshedActions = (
      updates[0]?.blocks as { type: string; elements?: { value: string }[] }[]
    ).find((block) => block.type === 'actions')

    expect(parseDecisionChoiceValue(refreshedActions?.elements?.[0]?.value ?? '')?.revision).toBe(1)
    expect(JSON.stringify(updates[0]?.blocks)).toContain('Updated question?')
    expect(ephemerals[0]?.text).toContain('updated after that card was posted')
  })

  test('losing click preserves winning Slack outcome instead of overwriting with Mexerica, and never overwrites unknown closure', async () => {
    activeConversation = makeConversation({
      inputRequests: [],
      closedInputRequests: [
        {
          id: 'req-1',
          question: 'Which environment?',
          outcome: 'answered',
          resolution: {
            source: 'slack',
            kind: 'answered',
            slackUserId: 'UWINNER',
            chosenOption: 'Staging',
          },
          slackMessages: [
            { workspaceId: WORKSPACE, channel: CHANNEL, ts: MESSAGE_TS, threadTs: THREAD_TS },
          ],
        },
      ],
    })

    await handleDecisionChoiceInteraction(clickPayload())

    expect(wokenTurns).toEqual([])
    expect(updates).toHaveLength(1)
    expect(updates[0]?.text).toBe('✓ Answered in Slack by <@UWINNER>: Staging')
    expect(updates[0]?.text).not.toContain('Answered in Mexerica')

    updates.length = 0
    ephemerals.length = 0
    activeConversation = makeConversation({ inputRequests: [], closedInputRequests: [] })

    await handleDecisionChoiceInteraction(clickPayload())

    expect(updates).toEqual([])
    expect(ephemerals[0]?.text).toContain('no longer open')
  })

  test('rejects clicks on archived conversations without waking or unarchiving', async () => {
    activeConversation = makeConversation({ archivedAt: new Date() })

    await handleDecisionChoiceInteraction(clickPayload())

    expect(wokenTurns).toEqual([])
    expect(updates).toEqual([])
    expect(ephemerals[0]?.text).toContain('archived')
  })

  test('enforces strict message binding: rejects missing channel/ts, mismatched action_id, wrong threadTs, or unrecorded messageTs', async () => {
    await handleDecisionChoiceInteraction(clickPayload({ channelId: undefined }))
    expect(responseUrls[0]).toMatchObject({ text: 'This decision button could not be verified.' })

    ephemerals.length = 0
    await handleDecisionChoiceInteraction(clickPayload({ actionId: 'mexerica_decision_choice:9' }))
    expect(responseUrls[1]).toMatchObject({ text: 'This decision button is malformed.' })

    ephemerals.length = 0
    await handleDecisionChoiceInteraction(clickPayload({ threadTs: '9999.9999' }))
    expect(ephemerals[0]?.text).toContain('no longer belongs')

    ephemerals.length = 0
    await handleDecisionChoiceInteraction(clickPayload({ messageTs: '1700999999.999999' }))
    expect(ephemerals[0]?.text).toContain('not linked to an active card')
    expect(wokenTurns).toEqual([])
    expect(updates).toEqual([])
  })

  test('teammate can answer preference but not owner-only approval, and outsider is rejected', async () => {
    activeMapping = makeMapping(TEAMMATE_ID, true)
    anyMapping = activeMapping
    await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 0 }))
    expect(wokenTurns).toHaveLength(1)

    wokenTurns.length = 0
    activeConversation = makeConversation({
      inputRequests: [
        {
          id: 'req-approval',
          category: 'approval',
          question: 'Delete prod?',
          options: ['Yes', 'No'],
          askedAt: new Date(),
          status: 'open',
          slackMessages: [
            { workspaceId: WORKSPACE, channel: CHANNEL, ts: MESSAGE_TS, threadTs: THREAD_TS },
          ],
        },
      ],
    })
    await handleDecisionChoiceInteraction(clickPayload({ requestId: 'req-approval' }))
    expect(wokenTurns).toEqual([])
    expect(ephemerals[0]?.text).toContain('Only the conversation owner')

    ephemerals.length = 0
    teamMembers.add(OUTSIDER_ID)
    activeMapping = makeMapping(OUTSIDER_ID, true)
    anyMapping = activeMapping
    await handleDecisionChoiceInteraction(clickPayload({ requestId: 'req-approval' }))
    expect(ephemerals[0]?.text).toContain('do not have permission')
  })
})

describe('bidirectional reconciliation across answer, dismiss, withdraw, expire, and chat reply', () => {
  test('answerDecision, dismissDecision, withdrawInputRequest, withdrawExpiredInputRequests, and resolveByReply all reconcile Slack cards', async () => {
    await answerDecision({
      conversation: activeConversation!,
      requestId: 'req-1',
      answer: { choices: ['Staging'] },
      actor: { id: OWNER_ID, displayName: 'Ana Silva' },
      teamId: TEAM,
    })
    await flushMicrotasks()
    expect(updates.at(-1)?.text).toBe('✓ Answered in Mexerica')

    activeConversation = makeConversation()
    await dismissDecision({
      conversation: activeConversation,
      requestId: 'req-1',
      actor: { id: OWNER_ID, displayName: 'Ana Silva' },
      teamId: TEAM,
    })
    await flushMicrotasks()
    expect(updates.at(-1)?.text).toBe('Dismissed in Mexerica')

    activeConversation = makeConversation()
    await withdrawInputRequest(SESSION, OWNER_ID, 'req-1')
    await flushMicrotasks()
    expect(updates.at(-1)?.text).toBe('Withdrawn in Mexerica')

    activeConversation = makeConversation({
      inputRequests: [
        {
          ...makeConversation().inputRequests![0]!,
          expiresAt: new Date(Date.now() - 10_000),
        },
      ],
    })
    await withdrawExpiredInputRequests()
    await flushMicrotasks()
    expect(updates.at(-1)?.text).toBe('Expired in Mexerica')

    activeConversation = makeConversation()
    expect(await resolveByReply(SESSION, OWNER_ID, 'req-1')).toBe(true)
    await flushMicrotasks()
    expect(updates.at(-1)?.text).toBe('✓ Answered in Mexerica')
  })
})
