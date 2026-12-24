import { beforeEach, describe, expect, test } from 'bun:test'
import { Collection } from 'mongodb'

import { AppError } from '@/lib/errors'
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
  usersInfoCalls: 0,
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
  accountBlocked: false,
  failSlackUpdate: false as boolean | Error | (() => Error | null),
  storedSlackMappingRow: null as SlackUserMapping | null,
  injectRefBeforeAtomicClose: null as {
    workspaceId: string
    channel: string
    ts: string
    teamId: string
  } | null,
  onBeforeAtomicClose: null as (() => Promise<void>) | null,
  onAfterAtomicClose: null as (() => Promise<void>) | null,
  onPostSlackMessage: null as (() => Promise<void>) | null,
  onStartTurn: null as (() => void) | null,
  closedPatchCalls: 0,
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
  options: { createdBy?: string; confirmed?: boolean; confirmedFor?: string } = {},
): SlackUserMapping {
  const confirmed = options.confirmed ?? true
  const defaultConfirmedFor = confirmed ? `${WORKSPACE}:${TEAM}:${SLACK_USER}:${userId}` : undefined
  const confirmedFor = options.confirmedFor ?? defaultConfirmedFor

  return {
    slackWorkspaceId: WORKSPACE,
    slackUserId: SLACK_USER,
    teamId: TEAM,
    nuphosUserId: userId,
    enabled,
    confirmed,
    ...(confirmedFor ? { confirmedFor } : {}),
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

function resolvePipelinePath(
  path: string,
  doc: Record<string, unknown>,
  vars: Record<string, unknown>,
): unknown {
  const parts = path.startsWith('$$') ? path.slice(2).split('.') : path.slice(1).split('.')
  let value: unknown = path.startsWith('$$') ? vars[parts[0] ?? ''] : doc[parts[0] ?? '']

  for (const part of parts.slice(1)) {
    value =
      value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined
  }

  return value
}

function evalPipelineOp(
  op: string,
  arg: unknown,
  doc: Record<string, unknown>,
  vars: Record<string, unknown>,
): unknown {
  const evalExpr = (expr: unknown, nextVars = vars): unknown =>
    evalPipelineExpr(expr, doc, nextVars)

  switch (op) {
    case '$literal':
      return structuredClone(arg)
    case '$ifNull': {
      const [first, fallback] = arg as [unknown, unknown]

      return evalExpr(first) ?? evalExpr(fallback)
    }
    case '$isArray':
      return Array.isArray(evalExpr(arg))
    case '$size':
      return (evalExpr(arg) as unknown[]).length
    case '$eq': {
      const [a, b] = arg as [unknown, unknown]

      return evalExpr(a) === evalExpr(b)
    }
    case '$ne': {
      const [a, b] = arg as [unknown, unknown]

      return evalExpr(a) !== evalExpr(b)
    }
    case '$gt': {
      const [a, b] = arg as [unknown, unknown]

      return (evalExpr(a) as number) > (evalExpr(b) as number)
    }
    case '$or':
      return (arg as unknown[]).some((item) => Boolean(evalExpr(item)))
    case '$cond': {
      const [cond, thenExpr, elseExpr] = arg as [unknown, unknown, unknown]

      return evalExpr(cond) ? evalExpr(thenExpr) : evalExpr(elseExpr)
    }
    case '$arrayElemAt': {
      const [arrExpr, idx] = arg as [unknown, number]

      return (evalExpr(arrExpr) as unknown[])[idx]
    }
    case '$filter': {
      const spec = arg as { input: unknown; as: string; cond: unknown }

      return (evalExpr(spec.input) as unknown[]).filter((item) =>
        Boolean(evalExpr(spec.cond, { ...vars, [spec.as]: item })),
      )
    }
    case '$let': {
      const spec = arg as { vars: Record<string, unknown>; in: unknown }
      const scoped = { ...vars }

      for (const [k, v] of Object.entries(spec.vars)) scoped[k] = evalExpr(v)

      return evalExpr(spec.in, scoped)
    }
    case '$mergeObjects':
      return Object.assign(
        {},
        ...(arg as unknown[]).map((part) => evalExpr(part) as Record<string, unknown>),
      )
    case '$concatArrays':
      return (arg as unknown[]).flatMap((part) => evalExpr(part) as unknown[])
    case '$slice': {
      const [arrExpr, count] = arg as [unknown, number]
      const arr = evalExpr(arrExpr) as unknown[]

      return count < 0 ? arr.slice(count) : arr.slice(0, count)
    }
    default:
      throw new Error(`Unsupported pipeline op in test double: ${op}`)
  }
}

function evalPipelineExpr(
  expr: unknown,
  doc: Record<string, unknown>,
  vars: Record<string, unknown> = {},
): unknown {
  if (typeof expr === 'string' && expr.startsWith('$')) return resolvePipelinePath(expr, doc, vars)
  if (Array.isArray(expr)) return expr.map((item) => evalPipelineExpr(item, doc, vars))
  if (!expr || typeof expr !== 'object') return expr
  const entries = Object.entries(expr as Record<string, unknown>)

  if (entries.length === 1 && entries[0]?.[0].startsWith('$')) {
    return evalPipelineOp(entries[0][0], entries[0][1], doc, vars)
  }

  return Object.fromEntries(entries.map(([k, v]) => [k, evalPipelineExpr(v, doc, vars)]))
}

function applyConversationPipeline(
  doc: AgentConversation,
  pipeline: Record<string, unknown>[],
): void {
  const record = doc as unknown as Record<string, unknown>

  for (const stage of pipeline) {
    const setStage = stage.$set as Record<string, unknown> | undefined

    if (setStage) {
      const snapshot = structuredClone(record)

      for (const [field, expr] of Object.entries(setStage)) {
        record[field] = evalPipelineExpr(expr, snapshot)
      }
    }
  }
}

function applyConversationUpdate(
  doc: AgentConversation,
  update: Record<string, unknown> | Record<string, unknown>[],
): void {
  if (Array.isArray(update)) {
    applyConversationPipeline(doc, update)

    return
  }
  const pulled = (update.$pull as { inputRequests?: { id: string } } | undefined)?.inputRequests?.id
  const push = update.$push as
    { closedInputRequests?: { $each: unknown[] }; waitingAnswers?: unknown } | undefined
  const set = update.$set as Record<string, unknown> | undefined
  const addToSet = update.$addToSet as Record<string, unknown> | undefined

  if (pulled && doc.inputRequests) {
    doc.inputRequests = doc.inputRequests.filter((entry) => entry.id !== pulled)
  }
  if (push?.closedInputRequests) {
    doc.closedInputRequests = [
      ...(doc.closedInputRequests ?? []),
      ...structuredClone(
        push.closedInputRequests.$each as NonNullable<AgentConversation['closedInputRequests']>,
      ),
    ]
  }
  if (push?.waitingAnswers) {
    doc.waitingAnswers = [
      ...(doc.waitingAnswers ?? []),
      push.waitingAnswers as NonNullable<AgentConversation['waitingAnswers']>[number],
    ]
  }
  if (addToSet?.['closedInputRequests.$.slackMessages'] && doc.closedInputRequests?.length) {
    const last = doc.closedInputRequests.at(-1)

    if (last) {
      type RefList = NonNullable<typeof last.slackMessages>
      const payload = addToSet['closedInputRequests.$.slackMessages'] as
        { $each: RefList } | RefList[number]
      const incoming: RefList = '$each' in payload ? payload.$each : [payload]
      const existing = last.slackMessages ?? []
      const merged = [...existing]

      for (const ref of incoming) {
        if (!merged.some((item) => item.workspaceId === ref.workspaceId && item.ts === ref.ts)) {
          merged.push(ref)
        }
      }
      last.slackMessages = merged
    }
  }
  if (set?.['inputRequests.$.slackPublishPending'] === true && doc.inputRequests?.[0]) {
    doc.inputRequests[0].slackPublishPending = true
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

const setMapping = (next: SlackUserMapping | null) => {
  testState.activeMapping = next
  testState.anyMapping = next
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
          if (name === 'slack_user_mappings') {
            return Promise.resolve(testState.storedSlackMappingRow)
          }
          // Whether an account is blocked (account-standing.ts).
          if (name === 'users' && '$or' in filter)
            return Promise.resolve(testState.accountBlocked ? { _id: 'blocked' } : null)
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
        findOneAndUpdate: async (
          filter: Record<string, unknown>,
          update: Record<string, unknown> | Record<string, unknown>[],
          opts?: { returnDocument?: 'before' | 'after' },
        ) => {
          if (name === 'slack_user_mappings') {
            const setOnInsert = (update as Record<string, unknown>).$setOnInsert as
              SlackUserMapping | undefined

            testState.storedSlackMappingRow ??= setOnInsert ? { ...setOnInsert } : null

            return testState.storedSlackMappingRow
          }
          if (testState.onBeforeAtomicClose) {
            const preHook = testState.onBeforeAtomicClose

            testState.onBeforeAtomicClose = null
            await preHook()
          }
          const doc = testState.activeConversation

          if (testState.dbMatchCount === 0 || !doc || !matchesConversationFilter(doc, filter)) {
            return null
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
          if (testState.onAfterAtomicClose) {
            const hook = testState.onAfterAtomicClose

            testState.onAfterAtomicClose = null
            await hook()
          }

          return opts?.returnDocument === 'before' ? before : structuredClone(doc)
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
          const set = update.$set as Record<string, unknown> | undefined

          if (matchesClosed && set?.['closedInputRequests.$.resolution']) {
            testState.closedPatchCalls += 1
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
    testState.onStartTurn?.()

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

    return realSlackAgentBot.insertAutoSlackUserMapping(args)
  },
})
useSlackApi({
  slackApiGet: () => {
    testState.usersInfoCalls += 1

    return Promise.resolve({ ok: true, user: { profile: { email: 'ana@mexerica.test' } } })
  },
  postSlackEphemeral: (args) => {
    ephemerals.push(args)

    return Promise.resolve({ ok: true })
  },
  postSlackMessage: async () => {
    await testState.onPostSlackMessage?.()
    testState.tsSeq += 1

    return { ok: true, ts: `1700000001.${String(testState.tsSeq).padStart(6, '0')}` }
  },
  postSlackResponseUrl: (_url, body) => {
    responseUrls.push(body)

    return Promise.resolve()
  },
  updateSlackMessage: (args) => {
    let failure: Error | null = null

    if (typeof testState.failSlackUpdate === 'function') {
      failure = testState.failSlackUpdate()
    } else if (testState.failSlackUpdate instanceof Error) {
      failure = testState.failSlackUpdate
    } else if (testState.failSlackUpdate) {
      failure = new Error('rate_limited')
    }
    if (failure) return Promise.reject(failure)
    updates.push(args)

    return Promise.resolve({ ok: true })
  },
})

const { answerDecision, dismissDecision } = await import('@/lib/agent/decision-answer')
const {
  markInputRequestSlackPublishPending,
  recordInputRequestSlackMessage,
  resolveInputRequestRecord,
  withdrawExpiredInputRequests,
  withdrawInputRequest,
} = await import('@/lib/agent/db/pending-decision')
const { resolveSlackSelfMapping } = await import('@/lib/slack/self-mapping')
const { concludeChatConnect } = await import('@/mexerica/chat-connect-mcp-select')
const { resolveByReply } = await import('@/mexerica/chat-connect-reply')
const { concludeSettingsCard } = await import('@/mexerica/chat-settings/conclude')
const {
  DECISION_CHOICE_ACTION_PREFIX,
  encodeDecisionChoiceValue,
  parseDecisionChoiceValue,
  publishDecisionToSlack,
} = await import('./slack-decision-cards')
const { handleDecisionChoiceInteraction } = await import('./slack-decision-decide')
const { registerSlackDecisionCardHooks } = await import('./slack-decision-wiring')

registerSlackDecisionCardHooks()

const { isDefinitiveSlackApiRefusal } = await import('./slack-decision-errors')
const { isTransientSlackUpdateError, reconcileSlackDecisionCards } =
  await import('./slack-decision-reconcile')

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
  testState.usersInfoCalls = 0
  testState.activeThread = makeThread()
  testState.activeBotTeamId = TEAM
  testState.activeChannelGrant = null
  testState.activeMapping = makeMapping(OWNER_ID, true, { confirmed: true })
  testState.anyMapping = testState.activeMapping
  testState.activeConversation = makeConversation()
  testState.teamMembers = new Set([OWNER_ID, TEAMMATE_ID])
  testState.dbMatchCount = 1
  testState.accountBlocked = false
  testState.failSlackUpdate = false
  testState.storedSlackMappingRow = null
  testState.injectRefBeforeAtomicClose = null
  testState.onBeforeAtomicClose = null
  testState.onAfterAtomicClose = null
  testState.onPostSlackMessage = null
  testState.onStartTurn = null
  testState.closedPatchCalls = 0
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

  test('a click without a confirmed link never creates a link or records an answer, even on a non-sensitive decision', async () => {
    testState.activeMapping = null
    testState.anyMapping = null

    await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 1 }))
    await flushMicrotasks()

    expect(testState.usersInfoCalls).toBe(0)
    expect(testState.autoLinkCalls).toBe(0)
    expect(testState.storedSlackMappingRow).toBeNull()
    expect(wokenTurns).toEqual([])
    expect(updates).toEqual([])
    expect(testState.activeConversation?.inputRequests?.[0]?.status).toBe('open')
    expect(testState.activeConversation?.closedInputRequests ?? []).toEqual([])
    expect(ephemerals[0]?.text).toContain('Link your Slack account')

    ephemerals.length = 0
    testState.activeMapping = makeMapping(OWNER_ID, true, {
      createdBy: 'auto:slack-email',
      confirmed: false,
    })
    testState.anyMapping = testState.activeMapping

    await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 1 }))
    await flushMicrotasks()

    expect(testState.autoLinkCalls).toBe(0)
    expect(wokenTurns).toEqual([])
    expect(updates).toEqual([])
    expect(testState.activeConversation?.inputRequests?.[0]?.status).toBe('open')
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

  test('a blocked account decides nothing, and its link stays', async () => {
    testState.accountBlocked = true
    await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 0 }))
    expect(wokenTurns).toEqual([])
    expect(ephemerals.at(-1)?.text).toBe('This account has been disabled.')
    testState.accountBlocked = false
    await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 0 }))
    expect(wokenTurns).toHaveLength(1)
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

  test('atomic close merges concurrent Slack ref appended to closedInputRequests without overwriting it', async () => {
    const baseReq = makeConversation().inputRequests?.[0]

    setConversation(
      makeConversation({
        inputRequests: baseReq ? [{ ...baseReq, slackMessages: undefined }] : [],
      }),
    )
    const ref1 = {
      workspaceId: WORKSPACE,
      channel: CHANNEL,
      ts: '1700000999.000001',
      teamId: TEAM,
    }
    const ref2 = {
      workspaceId: WORKSPACE,
      channel: CHANNEL,
      ts: '1700000999.000002',
      teamId: TEAM,
    }

    testState.injectRefBeforeAtomicClose = ref1
    testState.onAfterAtomicClose = async () => {
      const recordedOpen = await recordInputRequestSlackMessage(SESSION, OWNER_ID, 'req-1', ref2, 0)

      expect(recordedOpen).toBe(false)
    }

    const closed = await resolveInputRequestRecord(SESSION, OWNER_ID, 'req-1', {
      resolution: { source: 'mexerica', kind: 'answered' },
    })

    await flushMicrotasks()
    expect(closed?.slackMessages).toHaveLength(1)
    expect(updates).toHaveLength(1)
    expect(updates[0]?.ts).toBe(ref1.ts)
    const persistedRefs =
      testState.activeConversation?.closedInputRequests?.[0]?.slackMessages ?? []

    expect(testState.closedPatchCalls).toBe(0)
    expect(persistedRefs.map((ref) => ref.ts)).toEqual([ref1.ts, ref2.ts])
  })

  test('dismissing in Mexerica while initial chat.postMessage is in flight persists dismissed resolution and reconciles Slack to Dismissed in Mexerica', async () => {
    const baseReq = makeConversation().inputRequests?.[0]
    const openWithoutSlackRefs = baseReq ? { ...baseReq, slackMessages: undefined } : undefined
    const conversation = makeConversation({
      inputRequests: openWithoutSlackRefs ? [openWithoutSlackRefs] : [],
      closedInputRequests: [],
    })

    setConversation(conversation)
    testState.onPostSlackMessage = async () => {
      // By the time chat.postMessage starts, the pending marker is already stamped on the open request.
      expect(testState.activeConversation?.inputRequests?.[0]?.slackPublishPending).toBe(true)
      await dismissDecision({
        conversation: structuredClone(testState.activeConversation!),
        requestId: 'req-1',
        actor: { id: OWNER_ID, displayName: 'Ana Silva' },
        teamId: TEAM,
      })
      // Dismissal persisted `resolution: { source: 'mexerica', kind: 'dismissed' }` in the same closing write.
      expect(testState.activeConversation?.closedInputRequests?.[0]?.resolution).toEqual({
        source: 'mexerica',
        kind: 'dismissed',
      })
    }

    const ref = await publishDecisionToSlack({
      sessionId: SESSION,
      ownerUserId: OWNER_ID,
      teamId: TEAM,
      request: openWithoutSlackRefs!,
    })

    await flushMicrotasks()
    expect(ref).toBeNull()
    expect(updates).toHaveLength(1)
    expect(updates[0]?.text).toBe('Dismissed in Mexerica')
    expect(updates[0]?.text).not.toContain('Answered in Mexerica')
  })

  test('markInputRequestSlackPublishPending racing between close findOne and atomic findOneAndUpdate writes dismissed resolution in one atomic update with zero intermediate state', async () => {
    const baseReq = makeConversation().inputRequests?.[0]
    const openWithoutSlackRefs = baseReq ? { ...baseReq, slackMessages: undefined } : undefined
    const conversation = makeConversation({
      inputRequests: openWithoutSlackRefs ? [openWithoutSlackRefs] : [],
      closedInputRequests: [],
    })

    setConversation(conversation)
    // Simulate dismissDecision reading findOne BEFORE slackPublishPending is set,
    // and markInputRequestSlackPublishPending running right BEFORE the atomic findOneAndUpdate.
    testState.onBeforeAtomicClose = async () => {
      expect(await markInputRequestSlackPublishPending(SESSION, OWNER_ID, 'req-1')).toBe(true)
    }

    await dismissDecision({
      conversation: structuredClone(conversation),
      requestId: 'req-1',
      actor: { id: OWNER_ID, displayName: 'Ana Silva' },
      teamId: TEAM,
    })

    // Zero corrective updateOne patches were issued — resolution was written atomically in findOneAndUpdate.
    expect(testState.closedPatchCalls).toBe(0)
    expect(testState.activeConversation?.inputRequests).toEqual([])
    expect(testState.activeConversation?.closedInputRequests).toEqual([
      {
        id: 'req-1',
        question: 'Which environment?',
        outcome: 'answered',
        resolution: { source: 'mexerica', kind: 'dismissed' },
      },
    ])

    // When the concurrent Slack post completes and records its ref on closedInputRequests,
    // reconciliation reads the already-persisted dismissed resolution and shows Dismissed in Mexerica.
    const orphanRef = {
      workspaceId: WORKSPACE,
      channel: CHANNEL,
      ts: '1700000999.000777',
      threadTs: THREAD_TS,
      teamId: TEAM,
    }
    const recordedOpen = await recordInputRequestSlackMessage(
      SESSION,
      OWNER_ID,
      'req-1',
      orphanRef,
      0,
    )

    expect(recordedOpen).toBe(false)
    const closedEntry = testState.activeConversation?.closedInputRequests?.[0]

    expect(closedEntry?.resolution).toEqual({ source: 'mexerica', kind: 'dismissed' })
    expect(closedEntry?.slackMessages).toEqual([orphanRef])
    await reconcileSlackDecisionCards(
      {
        id: 'req-1',
        sessionId: SESSION,
        ownerUserId: OWNER_ID,
        teamId: TEAM,
        question: closedEntry?.question,
        slackMessages: closedEntry?.slackMessages,
      },
      closedEntry!.resolution!,
    )
    expect(updates).toHaveLength(1)
    expect(updates[0]?.text).toBe('Dismissed in Mexerica')
    expect(updates[0]?.text).not.toContain('Answered in Mexerica')
  })

  test('revoking grant during click blocks both chat.update and response_url replace_original, while transient update error on active grant uses response_url', async () => {
    testState.activeBotTeamId = 'other-host-team'
    testState.activeChannelGrant = {
      slackWorkspaceId: WORKSPACE,
      slackChannelId: CHANNEL,
      teamId: TEAM,
      enabled: true,
      createdBy: 'admin',
      createdAt: new Date(),
      updatedAt: new Date(),
    }
    testState.onStartTurn = () => {
      testState.activeChannelGrant = null
    }

    await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 0 }))
    expect(updates).toEqual([])
    expect(responseUrls).toEqual([])

    testState.onStartTurn = null
    testState.activeBotTeamId = TEAM
    testState.failSlackUpdate = new Error('rate_limited')
    testState.tsSeq += 1
    testState.messageTs = `1700000001.${String(testState.tsSeq).padStart(6, '0')}`
    setConversation(makeConversation())

    await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 0 }))
    expect(updates).toEqual([])
    expect(responseUrls).toHaveLength(1)
    expect(responseUrls[0]).toMatchObject({ replace_original: true })
  })

  test('non-transient Slack update errors and post-check grant revocation never invoke response_url fallback', async () => {
    for (const code of [
      'not_in_channel',
      'token_revoked',
      'channel_not_found',
      'missing_scope',
      'invalid_auth',
      'restricted_action',
      'cant_update_message',
      'Slack chat.update failed',
    ]) {
      updates.length = 0
      responseUrls.length = 0
      testState.tsSeq += 1
      testState.messageTs = `1700000001.${String(testState.tsSeq).padStart(6, '0')}`
      setConversation(makeConversation())
      testState.failSlackUpdate = new Error(code)

      await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 0 }))
      expect(updates).toEqual([])
      expect(responseUrls).toEqual([])
    }

    updates.length = 0
    responseUrls.length = 0
    testState.tsSeq += 1
    testState.messageTs = `1700000001.${String(testState.tsSeq).padStart(6, '0')}`
    testState.activeBotTeamId = 'other-host-team'
    testState.activeChannelGrant = {
      slackWorkspaceId: WORKSPACE,
      slackChannelId: CHANNEL,
      teamId: TEAM,
      enabled: true,
      createdBy: 'admin',
      createdAt: new Date(),
      updatedAt: new Date(),
    }
    setConversation(makeConversation())
    // Grant is revoked AFTER the initial resolveVerifiedBotForTarget check and BEFORE response_url.
    testState.failSlackUpdate = () => {
      testState.activeChannelGrant = null

      return new Error('rate_limited')
    }

    await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 0 }))
    expect(updates).toEqual([])
    expect(responseUrls).toEqual([])
  })

  test('encapsulated permanent request failures are never classified as transient, while structured network/5xx causes are', async () => {
    const permanentWrapped = new Error('Slack chat.update request failed: Invalid URL', {
      cause: new TypeError('Invalid URL'),
    })
    const permanentAppError = new AppError(
      502,
      'slack_api_error',
      'Slack chat.update request failed: Invalid URL',
      undefined,
      { cause: new TypeError('Invalid URL') },
    )
    const explicitNonTransientWith503 = new AppError(
      502,
      'slack_api_error',
      'not_in_channel',
      undefined,
      { cause: { httpStatus: 503, slackError: 'not_in_channel' } },
    )
    const transientNetwork = new AppError(
      502,
      'slack_api_error',
      'Slack chat.update request failed: fetch failed',
      undefined,
      {
        cause: Object.assign(new TypeError('fetch failed'), {
          cause: Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }),
        }),
      },
    )
    const transientHttp503 = new AppError(
      502,
      'slack_api_error',
      'Slack chat.update failed',
      undefined,
      { cause: { httpStatus: 503 } },
    )
    const nonTransientHttp501 = new AppError(
      502,
      'slack_api_error',
      'Slack chat.update failed',
      undefined,
      { cause: { httpStatus: 501 } },
    )
    const nonTransientHttp511 = new AppError(
      502,
      'slack_api_error',
      'Slack chat.update failed',
      undefined,
      { cause: { httpStatus: 511 } },
    )

    expect(isTransientSlackUpdateError(permanentWrapped)).toBe(false)
    expect(isTransientSlackUpdateError(permanentAppError)).toBe(false)
    expect(isTransientSlackUpdateError(explicitNonTransientWith503)).toBe(false)
    expect(isTransientSlackUpdateError(nonTransientHttp501)).toBe(false)
    expect(isTransientSlackUpdateError(nonTransientHttp511)).toBe(false)
    expect(isTransientSlackUpdateError(transientNetwork)).toBe(true)
    expect(isTransientSlackUpdateError(transientHttp503)).toBe(true)
    for (const status of [429, 500, 502, 503, 504]) {
      expect(
        isTransientSlackUpdateError(
          new AppError(502, 'slack_api_error', 'Slack chat.update failed', undefined, {
            cause: { httpStatus: status },
          }),
        ),
      ).toBe(true)
    }

    for (const err of [
      permanentWrapped,
      permanentAppError,
      explicitNonTransientWith503,
      nonTransientHttp501,
      nonTransientHttp511,
    ]) {
      updates.length = 0
      responseUrls.length = 0
      testState.tsSeq += 1
      testState.messageTs = `1700000001.${String(testState.tsSeq).padStart(6, '0')}`
      setConversation(makeConversation())
      testState.failSlackUpdate = err

      await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 0 }))
      expect(updates).toEqual([])
      expect(responseUrls).toEqual([])
    }

    updates.length = 0
    responseUrls.length = 0
    testState.tsSeq += 1
    testState.messageTs = `1700000001.${String(testState.tsSeq).padStart(6, '0')}`
    setConversation(makeConversation())
    testState.failSlackUpdate = transientNetwork

    await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 0 }))
    expect(updates).toEqual([])
    expect(responseUrls).toHaveLength(1)
    expect(responseUrls[0]).toMatchObject({ replace_original: true })
  })

  test('non-boolean enabled values are rejected strictly across mapping lookup, confirmation check, and click handler', async () => {
    for (const rawEnabled of ['true', [true], 1] as unknown[]) {
      const malformed = {
        ...makeMapping(OWNER_ID, true, { confirmed: true }),
        enabled: rawEnabled as boolean,
      }

      expect(realSlackAgentBot.isConfirmedSlackUserMapping(malformed)).toBe(false)

      testState.storedSlackMappingRow = malformed
      expect(await realSlackAgentBot.getSlackUserMapping(WORKSPACE, TEAM, SLACK_USER)).toBeNull()

      wokenTurns.length = 0
      ephemerals.length = 0
      setMapping(malformed)
      testState.tsSeq += 1
      testState.messageTs = `1700000001.${String(testState.tsSeq).padStart(6, '0')}`
      setConversation(makeConversation())

      await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 0 }))
      expect(wokenTurns).toEqual([])
      expect(ephemerals[0]?.text).toContain('disabled')
    }
  })

  test('legacy mapping without confirmed/confirmedFor is refused fail-closed on sensitive approval and on preference', async () => {
    const legacyRow: SlackUserMapping = {
      slackWorkspaceId: WORKSPACE,
      slackUserId: SLACK_USER,
      teamId: TEAM,
      nuphosUserId: OWNER_ID,
      enabled: true,
      createdBy: 'manual-legacy',
      createdAt: new Date(),
      updatedAt: new Date(),
    }

    setMapping(legacyRow)
    setConversation(
      makeConversation({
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
      }),
    )

    await handleDecisionChoiceInteraction(clickPayload({ requestId: 'req-approval' }))
    expect(wokenTurns).toEqual([])
    expect(ephemerals[0]?.text).toContain('Confirm your Slack account link')

    ephemerals.length = 0
    setMapping({ ...legacyRow, confirmed: true })
    await handleDecisionChoiceInteraction(clickPayload({ requestId: 'req-approval' }))
    expect(wokenTurns).toEqual([])
    expect(ephemerals[0]?.text).toContain('Confirm your Slack account link')

    ephemerals.length = 0
    setMapping(legacyRow)
    testState.tsSeq += 1
    testState.messageTs = `1700000001.${String(testState.tsSeq).padStart(6, '0')}`
    setConversation(makeConversation())
    await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 0 }))
    expect(wokenTurns).toEqual([])
    expect(ephemerals[0]?.text).toContain('Confirm your Slack account link')
  })

  test('self-mapping never reactivates disabled row or inherits another user confirmed flag, and mismatched confirmedFor is refused on approval', async () => {
    testState.storedSlackMappingRow = makeMapping(OWNER_ID, false, {
      createdBy: OWNER_ID,
      confirmed: true,
    })
    const selfDeps = {
      getExisting: () => Promise.resolve(null),
      getMembers: () => Promise.resolve([{ id: TEAMMATE_ID, email: 'teammate@mexerica.test' }]),
      lookupByEmail: () => Promise.resolve(SLACK_USER),
      claim: realSlackAgentBot.claimSlackUserMapping,
    }
    const disabledAttempt = await resolveSlackSelfMapping(
      {
        botToken: 'xoxb-test',
        slackWorkspaceId: WORKSPACE,
        teamId: TEAM,
        nuphosUserId: TEAMMATE_ID,
      },
      selfDeps,
    )

    expect(disabledAttempt).toBeNull()
    expect(testState.storedSlackMappingRow.enabled).toBe(false)
    expect(testState.storedSlackMappingRow.nuphosUserId).toBe(OWNER_ID)

    testState.storedSlackMappingRow = makeMapping(OWNER_ID, true, {
      createdBy: OWNER_ID,
      confirmed: true,
    })
    const takeoverAttempt = await resolveSlackSelfMapping(
      {
        botToken: 'xoxb-test',
        slackWorkspaceId: WORKSPACE,
        teamId: TEAM,
        nuphosUserId: TEAMMATE_ID,
      },
      selfDeps,
    )

    expect(takeoverAttempt).toBeNull()
    expect(testState.storedSlackMappingRow.nuphosUserId).toBe(OWNER_ID)

    setConversation(
      makeConversation({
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
      }),
    )
    testState.activeMapping = makeMapping(OWNER_ID, true, {
      createdBy: OWNER_ID,
      confirmed: true,
      confirmedFor: `${WORKSPACE}:${TEAM}:${SLACK_USER}:${TEAMMATE_ID}`,
    })
    testState.anyMapping = testState.activeMapping

    await handleDecisionChoiceInteraction(clickPayload({ requestId: 'req-approval' }))
    expect(wokenTurns).toEqual([])
    expect(ephemerals[0]?.text).toContain('Confirm your Slack account link')
  })

  test('click on decision whose options converge after brandPayload is refused fail-closed', async () => {
    setConversation(
      makeConversation({
        inputRequests: [
          {
            id: 'req-brand',
            category: 'preference',
            question: 'Which backend?',
            options: ['Use Nuphos', 'Use Mexerica'],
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

    await handleDecisionChoiceInteraction(clickPayload({ requestId: 'req-brand', optionIndex: 0 }))
    expect(wokenTurns).toEqual([])
    expect(ephemerals[0]?.text).toContain('answered in the Mexerica app')
  })

  test('chat.update explicit access/auth refusals block response_url fallback even under HTTP 429, while publish/lookup still preserves publish_intent on 429', async () => {
    for (const slackError of [
      'not_in_channel',
      'channel_not_found',
      'is_archived',
      'missing_scope',
      'invalid_auth',
      'token_revoked',
      'account_inactive',
    ]) {
      const err429AccessRefusal = new AppError(502, 'slack_api_error', slackError, undefined, {
        cause: { httpStatus: 429, slackError, retryAfterMs: 60_000 },
      })

      // Edit path: explicit access/auth refusal MUST block response_url fallback even under HTTP 429.
      expect(isTransientSlackUpdateError(err429AccessRefusal)).toBe(false)
      // Publish / lookup path: HTTP 429 MUST still never be treated as a definitive refusal that deletes publish_intent.
      expect(isDefinitiveSlackApiRefusal(err429AccessRefusal)).toBe(false)

      updates.length = 0
      responseUrls.length = 0
      testState.tsSeq += 1
      testState.messageTs = `1700000001.${String(testState.tsSeq).padStart(6, '0')}`
      setConversation(makeConversation())
      testState.failSlackUpdate = err429AccessRefusal

      await handleDecisionChoiceInteraction(clickPayload({ optionIndex: 0 }))
      expect(updates).toEqual([])
      expect(responseUrls).toEqual([])
    }
  })
})
