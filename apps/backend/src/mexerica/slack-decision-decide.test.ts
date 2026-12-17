import { beforeEach, describe, expect, test } from 'bun:test'
import { Collection } from 'mongodb'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useConversationTurn } from '@/lib/test/doubles/conversation-turn'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { real as realSlackAgentBot, useSlackAgentBot } from '@/lib/test/doubles/slack-agent-bot'
import { useSlackApi } from '@/lib/test/doubles/slack-api'
import { useSlackInstallations } from '@/lib/test/doubles/slack-installations'

import type { AgentConversation } from '@/lib/agent/db'
import type { SlackAgentThread, SlackChannelMapping, SlackUserMapping } from '@/lib/slack/agent-bot'

const WORKSPACE = 'T1'
const CHANNEL = 'C1'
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

const testState = {
  autoLinkCalls: 0,
  messageTs: '1700000001.000100',
  tsSeq: 100,
  activeThread: null as SlackAgentThread | null,
  activeBotTeamId: TEAM,
  activeChannelGrant: null as SlackChannelMapping | null,
  activeMapping: null as SlackUserMapping | null,
  anyMapping: null as SlackUserMapping | null,
  activeConversation: null as AgentConversation | null,
  teamMembers: new Set<string>([OWNER_ID, TEAMMATE_ID]),
  dbMatchCount: 1,
  failSlackUpdate: false,
  storedSlackMappingRow: null as SlackUserMapping | null,
  injectRefBeforeAtomicClose: null as {
    workspaceId: string
    channel: string
    ts: string
    teamId: string
  } | null,
}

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

function makeMapping(
  userId: string,
  enabled = true,
  options: { createdBy?: string; confirmed?: boolean } = {},
): SlackUserMapping {
  return {
    slackWorkspaceId: WORKSPACE,
    slackUserId: SLACK_USER,
    teamId: TEAM,
    nuphosUserId: userId,
    enabled,
    confirmed: options.confirmed ?? true,
    createdBy: options.createdBy ?? userId,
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
          {
            workspaceId: WORKSPACE,
            channel: CHANNEL,
            ts: testState.messageTs,
            threadTs: THREAD_TS,
            teamId: TEAM,
          },
        ],
      },
    ],
    ...extra,
  }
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

function applyConversationUpdate(doc: AgentConversation, update: Record<string, unknown>): void {
  const pulled = (update.$pull as { inputRequests?: { id: string } } | undefined)?.inputRequests?.id
  const push = update.$push as
    { closedInputRequests?: { $each: unknown[] }; waitingAnswers?: unknown } | undefined
  const set = update.$set as Record<string, unknown> | undefined

  if (pulled && doc.inputRequests) {
    doc.inputRequests = doc.inputRequests.filter((entry) => entry.id !== pulled)
  }
  if (push?.closedInputRequests) {
    doc.closedInputRequests = [
      ...(doc.closedInputRequests ?? []),
      ...(push.closedInputRequests.$each as NonNullable<AgentConversation['closedInputRequests']>),
    ]
  }
  if (push?.waitingAnswers) {
    doc.waitingAnswers = [
      ...(doc.waitingAnswers ?? []),
      push.waitingAnswers as NonNullable<AgentConversation['waitingAnswers']>[number],
    ]
  }
  if (set && doc.closedInputRequests?.length) {
    const last = doc.closedInputRequests.at(-1)

    if (last) {
      if (set['closedInputRequests.$.slackMessages']) {
        last.slackMessages = set['closedInputRequests.$.slackMessages'] as typeof last.slackMessages
      }
      if (set['closedInputRequests.$.resolution']) {
        last.resolution = set['closedInputRequests.$.resolution'] as typeof last.resolution
      }
    }
  }
}

const setConversation = (next: AgentConversation | null) => {
  testState.activeConversation = next
}

useDb({
  withTransaction: async (body) => {
    const snapshot = testState.activeConversation
      ? structuredClone(testState.activeConversation)
      : null

    try {
      await body({ id: 'tx-session' } as never)
    } catch (error) {
      setConversation(snapshot)
      throw error
    }
  },
  db: () => ({
    collection: (name: string) =>
      Object.assign(Object.create(Collection.prototype) as Record<string, unknown>, {
        insertOne: () => Promise.resolve({ insertedId: 'evt-1' }),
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
          const doc = testState.activeConversation

          if (!doc || !matchesConversationFilter(doc, filter)) return Promise.resolve(null)

          return Promise.resolve(structuredClone(doc))
        },
        findOneAndUpdate: (
          filter: Record<string, unknown>,
          update: Record<string, unknown>,
          opts?: { returnDocument?: 'before' | 'after' },
        ) => {
          if (name === 'slack_user_mappings') {
            const setOnInsert = update.$setOnInsert as SlackUserMapping | undefined

            testState.storedSlackMappingRow ??= setOnInsert ? { ...setOnInsert } : null

            return Promise.resolve(testState.storedSlackMappingRow)
          }
          const doc = testState.activeConversation

          if (testState.dbMatchCount === 0 || !doc || !matchesConversationFilter(doc, filter)) {
            return Promise.resolve(null)
          }
          if (testState.injectRefBeforeAtomicClose && doc.inputRequests?.[0]) {
            doc.inputRequests[0].slackMessages = [
              ...(doc.inputRequests[0].slackMessages ?? []),
              testState.injectRefBeforeAtomicClose,
            ]
            testState.injectRefBeforeAtomicClose = null
          }
          const before = structuredClone(doc)

          applyConversationUpdate(doc, update)

          return Promise.resolve(opts?.returnDocument === 'before' ? before : structuredClone(doc))
        },
        updateOne: (filter: Record<string, unknown>, update: Record<string, unknown>) => {
          const doc = testState.activeConversation

          if (testState.dbMatchCount === 0 || !doc) return Promise.resolve({ matchedCount: 0 })
          const matchesClosed =
            typeof filter['closedInputRequests.id'] === 'string' &&
            Boolean(doc.closedInputRequests?.some((c) => c.id === filter['closedInputRequests.id']))

          if (!matchesClosed && !matchesConversationFilter(doc, filter)) {
            return Promise.resolve({ matchedCount: 0 })
          }
          applyConversationUpdate(doc, update)

          return Promise.resolve({ matchedCount: testState.dbMatchCount })
        },
        find: () => ({
          toArray: () =>
            Promise.resolve(
              testState.activeConversation ? [structuredClone(testState.activeConversation)] : [],
            ),
        }),
      }),
  }),
})
useIdentity({
  getTeamMembership: (userId, teamId) =>
    Promise.resolve(
      teamId === TEAM && testState.teamMembers.has(userId) ? ({ role: 'MEMBER' } as never) : null,
    ),
  getTeamMembers: () =>
    Promise.resolve([{ id: OWNER_ID, email: 'ana@mexerica.test', role: 'MEMBER' }] as never),
})
useAgentDb({
  getConversationBySessionId: () =>
    Promise.resolve(
      testState.activeConversation ? structuredClone(testState.activeConversation) : null,
    ),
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
      nuphosTeamId: testState.activeBotTeamId,
      binding: null,
    }),
})
useSlackAgentBot({
  getSlackAgentThreadBySessionId: () => Promise.resolve(testState.activeThread),
  getSlackChannelMapping: () => Promise.resolve(testState.activeChannelGrant),
  getSlackUserMapping: () => Promise.resolve(testState.activeMapping),
  getAnySlackUserMapping: () => Promise.resolve(testState.anyMapping),
  insertAutoSlackUserMapping: (args) => {
    testState.autoLinkCalls += 1

    return Promise.resolve(
      makeMapping(args.nuphosUserId, true, { createdBy: args.createdBy, confirmed: false }),
    )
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
    if (testState.failSlackUpdate) return Promise.reject(new Error('slack chat.update failed'))
    updates.push(args)

    return Promise.resolve({ ok: true })
  },
})

const { answerDecision, dismissDecision } = await import('@/lib/agent/decision-answer')
const { resolveInputRequestRecord, withdrawExpiredInputRequests, withdrawInputRequest } =
  await import('@/lib/agent/db/pending-decision')
const { concludeChatConnect } = await import('@/mexerica/chat-connect-mcp-select')
const { resolveByReply } = await import('@/mexerica/chat-connect-reply')
const { concludeSettingsCard } = await import('@/mexerica/chat-settings/conclude')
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
    messageTs: 'messageTs' in overrides ? overrides.messageTs : testState.messageTs,
    threadTs: 'threadTs' in overrides ? overrides.threadTs : THREAD_TS,
  }
}

beforeEach(() => {
  testState.tsSeq += 1
  testState.messageTs = `1700000001.${String(testState.tsSeq).padStart(6, '0')}`
  updates.length = 0
  ephemerals.length = 0
  responseUrls.length = 0
  wokenTurns.length = 0
  testState.autoLinkCalls = 0
  testState.activeThread = makeThread()
  testState.activeBotTeamId = TEAM
  testState.activeChannelGrant = null
  testState.activeMapping = makeMapping(OWNER_ID, true, { confirmed: true })
  testState.anyMapping = testState.activeMapping
  testState.activeConversation = makeConversation()
  testState.teamMembers = new Set([OWNER_ID, TEAMMATE_ID])
  testState.dbMatchCount = 1
  testState.failSlackUpdate = false
  testState.storedSlackMappingRow = null
  testState.injectRefBeforeAtomicClose = null
})

describe('handleDecisionChoiceInteraction security & lifecycle', () => {
  test('authorized owner answers inline and renders chosen option in plain_text block + escaped fallback', async () => {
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
    const blocks = updates[0]?.blocks as {
      type: string
      text?: { type: string; text: string; emoji?: boolean }
    }[]

    expect(blocks).toHaveLength(2)
    expect(blocks[0]?.text?.type).toBe('mrkdwn')
    expect(blocks[0]?.text?.text).toContain(`✓ Answered in Slack by <@${SLACK_USER}>`)
    expect(blocks[1]?.text).toEqual({
      type: 'plain_text',
      text: 'Production <@U999> & <!here>',
      emoji: true,
    })
    expect(JSON.stringify(blocks)).not.toContain('"actions"')
  })

  test('revoking cross-workspace channel grant rejects Slack click fail-closed', async () => {
    testState.activeBotTeamId = 'other-host-team'
    testState.activeChannelGrant = null

    await handleDecisionChoiceInteraction(clickPayload())

    expect(wokenTurns).toEqual([])
    expect(updates).toEqual([])
    expect(ephemerals[0]?.text).toContain('no longer has Slack access')
  })

  test('disabled user mapping is rejected without reactivating, and atomic insertAutoSlackUserMapping preserves enabled:false', async () => {
    testState.activeMapping = null
    testState.anyMapping = makeMapping(OWNER_ID, false)

    await handleDecisionChoiceInteraction(clickPayload())

    expect(testState.autoLinkCalls).toBe(0)
    expect(wokenTurns).toEqual([])
    expect(ephemerals[0]?.text).toContain('disabled')

    testState.storedSlackMappingRow = makeMapping(OWNER_ID, false)
    const inserted = await realSlackAgentBot.insertAutoSlackUserMapping({
      slackWorkspaceId: WORKSPACE,
      slackUserId: SLACK_USER,
      teamId: TEAM,
      nuphosUserId: OWNER_ID,
      createdBy: 'auto:slack-email',
    })

    expect(inserted).toBeNull()
    expect(testState.storedSlackMappingRow.enabled).toBe(false)

    testState.storedSlackMappingRow = null
    const fresh = await realSlackAgentBot.insertAutoSlackUserMapping({
      slackWorkspaceId: WORKSPACE,
      slackUserId: SLACK_USER,
      teamId: TEAM,
      nuphosUserId: OWNER_ID,
      createdBy: 'auto:slack-email',
    })

    expect(fresh?.enabled).toBe(true)
    expect(fresh?.confirmed).toBe(false)
  })

  test('sensitive approval decision refuses both unlinked and unconfirmed auto-linked users', async () => {
    testState.activeConversation = makeConversation({
      inputRequests: [
        {
          id: 'req-approval',
          category: 'approval',
          question: 'Delete prod bucket?',
          options: ['Approve', 'Cancel'],
          askedAt: new Date(),
          status: 'open',
          slackMessages: [
            {
              workspaceId: WORKSPACE,
              channel: CHANNEL,
              ts: testState.messageTs,
              threadTs: THREAD_TS,
              teamId: TEAM,
            },
          ],
        },
      ],
    })

    testState.activeMapping = null
    testState.anyMapping = null
    await handleDecisionChoiceInteraction(clickPayload({ requestId: 'req-approval' }))
    expect(testState.autoLinkCalls).toBe(0)
    expect(wokenTurns).toEqual([])
    expect(ephemerals[0]?.text).toContain('Link your Slack account')

    ephemerals.length = 0
    testState.activeMapping = makeMapping(OWNER_ID, true, {
      createdBy: 'auto:slack-email',
      confirmed: false,
    })
    testState.anyMapping = testState.activeMapping
    await handleDecisionChoiceInteraction(clickPayload({ requestId: 'req-approval' }))
    expect(wokenTurns).toEqual([])
    expect(ephemerals[0]?.text).toContain('Confirm your Slack account link')
  })

  test('stale revision after update_user_decision is refused and refreshes card with updated options', async () => {
    testState.activeConversation = makeConversation({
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
            {
              workspaceId: WORKSPACE,
              channel: CHANNEL,
              ts: testState.messageTs,
              threadTs: THREAD_TS,
              teamId: TEAM,
            },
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
    testState.activeConversation = makeConversation({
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
            {
              workspaceId: WORKSPACE,
              channel: CHANNEL,
              ts: testState.messageTs,
              threadTs: THREAD_TS,
              teamId: TEAM,
            },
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
    setConversation(makeConversation({ inputRequests: [], closedInputRequests: [] }))

    await handleDecisionChoiceInteraction(clickPayload())

    expect(updates).toEqual([])
    expect(ephemerals[0]?.text).toContain('no longer open')
  })

  test('rejects clicks on archived conversations without waking or unarchiving', async () => {
    testState.activeConversation = makeConversation({ archivedAt: new Date() })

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
    testState.activeMapping = makeMapping(TEAMMATE_ID, true, { confirmed: true })
    testState.anyMapping = testState.activeMapping
    await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 0 }))
    expect(wokenTurns).toHaveLength(1)

    wokenTurns.length = 0
    setConversation(
      makeConversation({
        inputRequests: [
          {
            id: 'req-approval',
            category: 'approval',
            question: 'Delete prod?',
            options: ['Yes', 'No'],
            askedAt: new Date(),
            status: 'open',
            slackMessages: [
              {
                workspaceId: WORKSPACE,
                channel: CHANNEL,
                ts: testState.messageTs,
                threadTs: THREAD_TS,
                teamId: TEAM,
              },
            ],
          },
        ],
      }),
    )
    await handleDecisionChoiceInteraction(clickPayload({ requestId: 'req-approval' }))
    expect(wokenTurns).toEqual([])
    expect(ephemerals[0]?.text).toContain('Only the conversation owner')

    ephemerals.length = 0
    testState.teamMembers.add(OUTSIDER_ID)
    testState.activeMapping = makeMapping(OUTSIDER_ID, true, { confirmed: true })
    testState.anyMapping = testState.activeMapping
    await handleDecisionChoiceInteraction(clickPayload({ requestId: 'req-approval' }))
    expect(ephemerals[0]?.text).toContain('do not have permission')
  })
})

describe('bidirectional reconciliation, transactions, atomic capture, and settings cards', () => {
  test('answerDecision, dismissDecision, withdrawInputRequest, withdrawExpiredInputRequests, resolveByReply, and concludeSettingsCard all reconcile Slack cards', async () => {
    await answerDecision({
      conversation: testState.activeConversation!,
      requestId: 'req-1',
      answer: { choices: ['Staging'] },
      actor: { id: OWNER_ID, displayName: 'Ana Silva' },
      teamId: TEAM,
    })
    await flushMicrotasks()
    expect(updates.at(-1)?.text).toBe('✓ Answered in Mexerica')

    const nextForDismiss = makeConversation()

    setConversation(nextForDismiss)
    await dismissDecision({
      conversation: nextForDismiss,
      requestId: 'req-1',
      actor: { id: OWNER_ID, displayName: 'Ana Silva' },
      teamId: TEAM,
    })
    await flushMicrotasks()
    expect(updates.at(-1)?.text).toBe('Dismissed in Mexerica')

    setConversation(makeConversation())
    await withdrawInputRequest(SESSION, OWNER_ID, 'req-1')
    await flushMicrotasks()
    expect(updates.at(-1)?.text).toBe('Withdrawn in Mexerica')

    const baseReq = makeConversation().inputRequests?.[0]

    setConversation(
      makeConversation({
        inputRequests: baseReq ? [{ ...baseReq, expiresAt: new Date(Date.now() - 10_000) }] : [],
      }),
    )
    await withdrawExpiredInputRequests()
    await flushMicrotasks()
    expect(updates.at(-1)?.text).toBe('Expired in Mexerica')

    setConversation(makeConversation())
    expect(await resolveByReply(SESSION, OWNER_ID, 'req-1')).toBe(true)
    await flushMicrotasks()
    expect(updates.at(-1)?.text).toBe('✓ Answered in Mexerica')

    const nextForSettings = makeConversation()

    setConversation(nextForSettings)
    expect(
      await concludeSettingsCard({
        sessionId: SESSION,
        userId: OWNER_ID,
        requestId: 'req-1',
        pending: { id: 'm1', role: 'user', text: 'Updated setting' } as never,
      }),
    ).toBe(true)
    await flushMicrotasks()
    expect(updates.at(-1)?.text).toBe('✓ Answered in Mexerica')
    expect(nextForSettings.waitingAnswers).toHaveLength(1)
  })

  test('withdrawExpiredInputRequests on non-Slack request keeps exact upstream closedInputRequests shape', async () => {
    testState.activeConversation = makeConversation({
      inputRequests: [
        {
          id: 'past',
          category: 'approval',
          question: 'Join the call?',
          askedAt: new Date('2026-12-12T09:00:00Z'),
          expiresAt: new Date('2026-12-12T09:59:59Z'),
          status: 'open',
        },
      ],
      closedInputRequests: [],
    })

    await withdrawExpiredInputRequests(new Date('2026-12-12T10:00:00Z'))

    expect(testState.activeConversation.closedInputRequests).toEqual([
      { id: 'past', question: 'Join the call?', outcome: 'withdrawn' },
    ])
    expect(updates).toEqual([])
  })

  test('concludeChatConnect suppresses Slack update on aborted transaction and reconciles after commit', async () => {
    await expect(
      concludeChatConnect({
        sessionId: SESSION,
        requestId: 'req-1',
        serverId: 'srv-1',
        botIds: [SESSION],
        userId: OWNER_ID,
        teamId: TEAM,
        pending: () => ({ id: 'm1', role: 'user', text: 'Connected' }) as never,
        bindDevice: () => Promise.reject(new Error('device bind aborted')),
      }),
    ).rejects.toThrow('device bind aborted')
    await flushMicrotasks()

    expect(updates).toEqual([])
    expect(testState.activeConversation?.inputRequests).toHaveLength(1)

    const selected = await concludeChatConnect({
      sessionId: SESSION,
      requestId: 'req-1',
      serverId: 'srv-1',
      botIds: [SESSION],
      userId: OWNER_ID,
      teamId: TEAM,
      pending: () => ({ id: 'm2', role: 'user', text: 'Connected' }) as never,
    })

    await flushMicrotasks()
    expect(selected).toEqual([SESSION])
    expect(updates).toHaveLength(1)
    expect(updates[0]?.text).toBe('✓ Answered in Mexerica')
  })

  test('atomic close captures Slack ref recorded between findOne and findOneAndUpdate', async () => {
    const baseReq = makeConversation().inputRequests?.[0]

    testState.activeConversation = makeConversation({
      inputRequests: baseReq ? [{ ...baseReq, slackMessages: undefined }] : [],
    })
    testState.injectRefBeforeAtomicClose = {
      workspaceId: WORKSPACE,
      channel: CHANNEL,
      ts: '1700000999.000001',
      teamId: TEAM,
    }

    const closed = await resolveInputRequestRecord(SESSION, OWNER_ID, 'req-1', {
      resolution: { source: 'mexerica', kind: 'answered' },
    })

    await flushMicrotasks()
    expect(closed?.slackMessages).toHaveLength(1)
    expect(updates).toHaveLength(1)
    expect(updates[0]?.ts).toBe('1700000999.000001')
  })
})
