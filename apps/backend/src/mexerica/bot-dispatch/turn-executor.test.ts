import { DelayedError } from 'bullmq'
import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { TurnRequeueDeferredError } from './deferred-requeue'
import { executeBotDispatchTurn } from './turn-executor'

import type { BotDispatchExecutorDeps, BotDispatchJobLike } from './turn-executor'
import type { AgentConversation } from '@/lib/agent/db'
import type { BotDispatchTurnJob } from '@/lib/agent/thread-queue'
import type { LinearWorkspaceBinding } from '@/models'

const TEAM_OID = new ObjectId('65f000000000000000000066')
const TEAM_ID = TEAM_OID.toHexString()
const BINDING_OID = new ObjectId('65f000000000000000000067')
const OWNER_ID = 'owner-1'

type ExecutorHarness = {
  conversation: AgentConversation | null
  botAncestor: AgentConversation | null
  sessionBusy: boolean
  isMember: boolean
  credentialAllowed: boolean
  verifiedActorId: string | null
  githubPermission: 'allowed' | 'denied'
  linearAllowList: string[] | undefined
  runCalls: number
  delayedUntil: number[]
  releasedCount: number
  reconciledCount: number
  reconcileOutcome: 'reconciled' | 'already_admitted' | 'conflict'
  reconcileThrows: boolean
  runTurnDeferError: TurnRequeueDeferredError | null
  lastRunTurnDeferFlag: boolean | undefined
}

let state: ExecutorHarness

const BOT: AgentConversation = {
  sessionId: 'bot-qa',
  userId: OWNER_ID,
  teamId: TEAM_ID,
  title: 'QA Bot',
  avatar: '05-rembrandt',
  agentRuntime: 'claude-code',
  firstMessage: '',
  messageCount: 0,
  createdAt: new Date(),
  lastActiveAt: new Date(),
}

function makeGithubJob(): BotDispatchTurnJob {
  return {
    sessionId: 'work-1',
    userId: OWNER_ID,
    teamId: TEAM_ID,
    messageId: 'msg-gh-1',
    locale: 'pt-BR',
    promptText: 'prompt',
    provider: 'github',
    senderName: 'GitHub Webhook',
    botSessionId: 'bot-qa',
    deliveryId: 'del-1',
    resourceKey: 'github/77/900/56',
    verifiedActorUserId: OWNER_ID,
    externalActor: {
      provider: 'github',
      providerUserId: '5001',
      login: 'alice',
      installationId: 77,
      repository: 'acme/app',
    },
    resourceScope: {
      key: 'github/77/900/56',
      provider: 'github',
      integrationId: '77',
    },
  }
}

function makeLinearJob(): BotDispatchTurnJob {
  return {
    sessionId: 'work-lin-1',
    userId: OWNER_ID,
    teamId: TEAM_ID,
    messageId: 'msg-lin-1',
    locale: 'pt-BR',
    promptText: 'prompt',
    provider: 'linear',
    senderName: 'Linear Webhook',
    botSessionId: 'bot-qa',
    deliveryId: 'del-lin-1',
    resourceKey: `linear/${BINDING_OID.toHexString()}/issue-1`,
    verifiedActorUserId: OWNER_ID,
    externalActor: {
      provider: 'linear',
      providerUserId: 'lin-user-1',
      organizationId: 'org-1',
    },
    resourceScope: {
      key: `linear/${BINDING_OID.toHexString()}/issue-1`,
      provider: 'linear',
      integrationId: BINDING_OID.toHexString(),
    },
  }
}

function makeBullJob(data: BotDispatchTurnJob): BotDispatchJobLike {
  return {
    data,
    moveToDelayed: (ts: number) => {
      state.delayedUntil.push(ts)

      return Promise.resolve()
    },
  }
}

function makeDeps(): Partial<BotDispatchExecutorDeps> {
  return {
    getConversation: () => Promise.resolve(state.conversation),
    beforeMachine: () => Promise.resolve('go'),
    reportBoxRefusal: () => Promise.resolve(),
    discardSleepReview: () => Promise.resolve(),
    hasPendingMessage: () => Promise.resolve(false),
    hasPersistedMessage: () => Promise.resolve(false),
    claimSessionRun: () =>
      Promise.resolve(
        state.sessionBusy
          ? null
          : () => {
              state.releasedCount += 1
            },
      ),
    runTurn: (data) => {
      state.lastRunTurnDeferFlag = data.deferRequeue
      if (state.runTurnDeferError) return Promise.reject(state.runTurnDeferError)
      state.runCalls += 1

      return Promise.resolve('end_turn')
    },
    getMembership: () => Promise.resolve(state.isMember ? ({ role: 'MEMBER' } as never) : null),
    resolveBotAncestor: () => Promise.resolve(state.botAncestor),
    checkCredentialAllowed: () => Promise.resolve(state.credentialAllowed),
    resolveVerifiedActor: () => Promise.resolve(state.verifiedActorId),
    checkGithubWrite: () => Promise.resolve(state.githubPermission),
    findLinearTeams: () =>
      Promise.resolve([
        {
          teamId: TEAM_OID,
          binding: {
            id: BINDING_OID,
            workspaceId: 'org-1',
            ...(state.linearAllowList
              ? { access: { memberAllowList: state.linearAllowList } }
              : {}),
          } as unknown as LinearWorkspaceBinding,
        },
      ]),
    reconcileSessionDelivery: () => {
      state.reconciledCount += 1
      if (state.reconcileThrows) return Promise.reject(new Error('Mongo timeout'))

      return Promise.resolve(state.reconcileOutcome)
    },
  }
}

beforeEach(() => {
  state = {
    conversation: {
      sessionId: 'work-1',
      userId: OWNER_ID,
      teamId: TEAM_ID,
      title: 'PR #56',
      firstMessage: '',
      messageCount: 0,
      createdAt: new Date(),
      lastActiveAt: new Date(),
      parentSessionId: 'bot-qa',
      linkedResources: [
        {
          id: 'res-1',
          key: 'github/77/900/56',
          provider: 'github',
          integrationId: '77',
          resourceId: '900/56',
          repository: 'acme/app',
          number: 56,
          title: 'PR #56',
          state: 'open',
          url: 'https://github.com/acme/app/pull/56',
          linkedAt: '2026-12-17T00:00:00Z',
        },
      ],
    },
    botAncestor: BOT,
    sessionBusy: false,
    isMember: true,
    credentialAllowed: true,
    verifiedActorId: OWNER_ID,
    githubPermission: 'allowed',
    linearAllowList: undefined,
    runCalls: 0,
    delayedUntil: [],
    releasedCount: 0,
    reconciledCount: 0,
    reconcileOutcome: 'reconciled',
    reconcileThrows: false,
    runTurnDeferError: null,
    lastRunTurnDeferFlag: undefined,
  }
})

describe('executeBotDispatchTurn — full worker revalidation & busy-session recheck', () => {
  test('executes GitHub turn when valid, and fails closed on revoked canPush, unlinked identity, unlinked resource, or ancestor change', async () => {
    const job = makeGithubJob()

    await executeBotDispatchTurn(makeBullJob(job), 'tok', makeDeps())
    expect(state.runCalls).toBe(1)
    expect(state.releasedCount).toBe(1)
    expect(state.reconciledCount).toBe(1)

    // GitHub push permission revoked while queued.
    state.githubPermission = 'denied'
    await executeBotDispatchTurn(makeBullJob(job), 'tok', makeDeps())
    expect(state.runCalls).toBe(1)
    state.githubPermission = 'allowed'

    // External GitHub identity unlinked from user while queued.
    state.verifiedActorId = null
    await executeBotDispatchTurn(makeBullJob(job), 'tok', makeDeps())
    expect(state.runCalls).toBe(1)
    state.verifiedActorId = OWNER_ID

    // Resource unlinked from conversation while queued.
    state.conversation!.linkedResources = []
    await executeBotDispatchTurn(makeBullJob(job), 'tok', makeDeps())
    expect(state.runCalls).toBe(1)
    state.conversation!.linkedResources = [
      {
        id: 'res-1',
        key: 'github/77/900/56',
        provider: 'github',
        integrationId: '77',
        resourceId: '900/56',
        title: 'PR #56',
        state: 'open',
        url: 'https://github.com/acme/app/pull/56',
        linkedAt: '2026-12-17T00:00:00Z',
      },
    ]

    // Bot ancestor changed while queued.
    state.botAncestor = { ...BOT, sessionId: 'other-bot' }
    await executeBotDispatchTurn(makeBullJob(job), 'tok', makeDeps())
    expect(state.runCalls).toBe(1)
  })

  test('delays busy session via DelayedError and revalidates fresh once the session becomes idle', async () => {
    const job = makeGithubJob()

    state.sessionBusy = true
    await expect(
      executeBotDispatchTurn(makeBullJob(job), 'tok-busy', makeDeps()),
    ).rejects.toBeInstanceOf(DelayedError)
    expect(state.delayedUntil).toHaveLength(1)
    expect(state.runCalls).toBe(0)

    // While session was busy, GitHub push permission was revoked: once idle, delayed retry drops the turn.
    state.sessionBusy = false
    state.githubPermission = 'denied'
    await executeBotDispatchTurn(makeBullJob(job), 'tok-idle', makeDeps())
    expect(state.runCalls).toBe(0)
    expect(state.releasedCount).toBe(1)
  })

  test('revalidates Linear external identity and workspace allowlist before running queued Linear turn', async () => {
    const job = makeLinearJob()

    state.conversation = {
      ...state.conversation!,
      sessionId: 'work-lin-1',
      linkedResources: [
        {
          id: 'res-lin-1',
          key: job.resourceScope.key,
          provider: 'linear',
          integrationId: BINDING_OID.toHexString(),
          resourceId: 'issue-1',
          title: 'MEP-903',
          state: 'Open',
          url: 'https://linear.app/acme/issue/MEP-903',
          linkedAt: '2026-12-17T00:00:00Z',
        },
      ],
    }

    await executeBotDispatchTurn(makeBullJob(job), 'tok', makeDeps())
    expect(state.runCalls).toBe(1)

    // Linear workspace allowlist revoked while queued.
    state.linearAllowList = ['someone-else']
    await executeBotDispatchTurn(makeBullJob(job), 'tok', makeDeps())
    expect(state.runCalls).toBe(1)
    state.linearAllowList = undefined

    // Linear external identity unlinked while queued.
    state.verifiedActorId = null
    await executeBotDispatchTurn(makeBullJob(job), 'tok', makeDeps())
    expect(state.runCalls).toBe(1)
  })

  test('passes deferRequeue: true, converts TurnRequeueDeferredError into DelayedError, and revalidates fresh on retry', async () => {
    const job = makeGithubJob()

    state.runTurnDeferError = new TurnRequeueDeferredError(new Error('Runtime draining'), 15_000)
    await expect(
      executeBotDispatchTurn(makeBullJob(job), 'tok-refuse', makeDeps()),
    ).rejects.toBeInstanceOf(DelayedError)
    expect(state.lastRunTurnDeferFlag).toBe(true)
    expect(state.delayedUntil).toHaveLength(1)
    expect(state.runCalls).toBe(0)
    expect(state.releasedCount).toBe(1)

    // Authorization revoked while delayed after runtime refusal -> retry drops turn fail-closed.
    state.runTurnDeferError = null
    state.githubPermission = 'denied'
    await executeBotDispatchTurn(makeBullJob(job), 'tok-retry', makeDeps())
    expect(state.runCalls).toBe(0)
    expect(state.releasedCount).toBe(2)
  })

  test('refuses execution on reconcileSessionDelivery conflict, returns executed=false, and propagates transient reconcile errors', async () => {
    const job = { ...makeGithubJob(), enqueueNonce: 'nonce-exec-1' }
    const executed = await executeBotDispatchTurn(makeBullJob(job), 'tok-ok', makeDeps())

    expect(executed).toEqual({
      executed: true,
      producer: 'bot_dispatch',
      jobId: job.messageId,
      enqueueNonce: 'nonce-exec-1',
    })
    expect(state.runCalls).toBe(1)

    state.reconcileOutcome = 'conflict'
    const conflicted = await executeBotDispatchTurn(makeBullJob(job), 'tok-conflict', makeDeps())

    expect(conflicted).toEqual({
      executed: false,
      producer: 'bot_dispatch',
      jobId: job.messageId,
      reason: 'delivery_conflict',
    })
    expect(state.runCalls).toBe(1)
    expect(state.releasedCount).toBe(2)

    state.reconcileThrows = true
    await expect(executeBotDispatchTurn(makeBullJob(job), 'tok-err', makeDeps())).rejects.toThrow(
      'Mongo timeout',
    )
    expect(state.runCalls).toBe(1)
    expect(state.releasedCount).toBe(3)
  })
})

test('a review without the machine runs no turn', async () => {
  const result = await executeBotDispatchTurn(makeBullJob(makeGithubJob()), 'token', {
    ...makeDeps(),
    beforeMachine: async (_conversation, _job, { revalidate }) => {
      expect(state.reconciledCount).toBe(1)
      expect(await revalidate()).toBe(true)

      return 'reviewed'
    },
  })

  expect(result.executed).toBe(true)
  expect(state.runCalls).toBe(0)
})

test('a refused Box tells the conversation', async () => {
  const job = makeGithubJob()
  let told = false
  const result = await executeBotDispatchTurn(makeBullJob(job), 'token', {
    ...makeDeps(),
    beforeMachine: async () => 'refused',
    reportBoxRefusal: async (scope, pending) => {
      expect(scope.targetSessionId).toBe(job.sessionId)
      expect(pending.id).toBe(job.messageId)
      told = true
    },
  })

  expect(told).toBe(true)
  expect(result).toMatchObject({ executed: false, reason: 'box_refused' })
  expect(state.runCalls).toBe(0)
})
