import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { renderAttributedMessage } from '@/lib/agent/message-metadata'

import { BotDispatchTransientError, buildDeliveryKey } from './idempotency'
import { parseLinearCommentCreateResult } from './linear-api'
import { dispatchLinearBotWebhook } from './linear-dispatch'
import { formatConfirmationComment, MEXERICA_DISPATCH_MARKER_PREFIX } from './parser'
import { MAX_TOTAL_PROMPT_CHARS } from './prompt'

import type { BotDispatchDeliveryKey, SessionDeliveryClaimInput } from './idempotency'
import type { LinearDispatchDeps } from './linear-dispatch'
import type { SessionResourceDraft } from './session'
import type { AgentConversation } from '@/lib/agent/db'
import type { BotDispatchTurnJob } from '@/lib/agent/thread-queue'
import type { LinearWorkspaceBinding } from '@/models'

const TEAM_OID = new ObjectId('65f000000000000000000002')
const TEAM_OID_2 = new ObjectId('65f000000000000000000003')
const BINDING_OID = new ObjectId('65f000000000000000000099')
const ORG_ID = 'org-linear-1'
const ISSUE_ID = '2c0899b2-0284-45ed-9bc8-bd3a1ecf4882'
const COMMENT_ID = '8f31d81c-97c3-4781-9f36-6d2f8484f011'
const OWNER_ID = 'user-owner'
const OTHER_MEMBER_ID = 'user-teammate'

function makeBinding(memberAllowList?: string[]): LinearWorkspaceBinding {
  return {
    id: BINDING_OID,
    label: 'Acme Linear',
    workspaceId: ORG_ID,
    workspaceName: 'Acme',
    organizationUrlKey: 'acme',
    accountId: 'linear-viewer-1',
    accountName: 'Admin',
    scope: 'read write',
    encryptedAccessToken: { v: 1, iv: '', tag: '', ciphertext: '' },
    createdAt: new Date(),
    ...(memberAllowList ? { access: { memberAllowList } } : {}),
  } as unknown as LinearWorkspaceBinding
}

const PRIVATE_BOT: AgentConversation = {
  sessionId: 'bot-triage-1',
  userId: OWNER_ID,
  teamId: TEAM_OID.toHexString(),
  title: 'Triage Bot',
  avatar: '05-rembrandt',
  agentRuntime: 'claude-code',
  runtimeId: 'rt-1',
  firstMessage: '',
  messageCount: 0,
  createdAt: new Date(),
  lastActiveAt: new Date(),
}
const PUBLIC_BOT: AgentConversation = { ...PRIVATE_BOT, public: true }

type DeliveryRecord = {
  status: 'pending' | 'dispatched' | 'confirmed'
  leaseToken?: string
  sessionId?: string
  confirmationState?: 'none' | 'claiming' | 'posted'
  confirmationLeaseToken?: string
  confirmationAttempted?: true
}

type State = {
  teams: { teamId: ObjectId; binding: LinearWorkspaceBinding }[]
  verifiedActorUserId: string | null
  ownCommentIds: Set<string>
  credentialAllowed: boolean
  commentMode: 'ok' | 'transient_error'
  markConfirmedThrows: boolean
  turnThrows: boolean
  deliveries: Map<string, DeliveryRecord>
  reservedSessions: Map<string, AgentConversation>
  startedTurns: {
    sessionId: string
    messageId: string
    text: string
    source: string
    metadata: unknown
  }[]
  postedComments: { id: string; issueId: string; body: string }[]
}

const originalPublicBots = config.mexericaPublicBots.enabled
let state: State
let tokenSeq = 0

afterAll(() => {
  config.mexericaPublicBots.enabled = originalPublicBots
})

function makeDeps(bots: AgentConversation[] = [PUBLIC_BOT]): Partial<LinearDispatchDeps> {
  return {
    findTeamsByOrganization: () => Promise.resolve(state.teams),
    isOwnComment: (id) => Promise.resolve(Boolean(id && state.ownCommentIds.has(id))),
    resolveVerifiedActor: () => Promise.resolve(state.verifiedActorUserId),
    fetchIssueSnapshot: () =>
      Promise.resolve({
        identifier: 'MEP-903',
        title: 'Webhook bot dispatch',
        url: 'https://linear.app/acme/issue/MEP-903',
        stateName: 'In Progress',
        stateType: 'started',
      }),
    listTeamBots: () => Promise.resolve(bots),
    findExistingComment: (_teamId, _binding, _issueId, marker) => {
      const match = state.postedComments.find((entry) => entry.body.includes(marker))

      return Promise.resolve(match?.id)
    },
    postComment: (_teamId, _binding, issueId, body) => {
      if (state.commentMode === 'transient_error') {
        return Promise.reject(new BotDispatchTransientError('Linear 502'))
      }
      const id = `lin-comment-${String(state.postedComments.length + 1)}`

      state.postedComments.push({ id, issueId, body })

      return Promise.resolve(id)
    },
    claimConfirmation: (key) => {
      const row = state.deliveries.get(buildDeliveryKey(key))

      if (row?.status !== 'dispatched' || row.confirmationState !== 'none') {
        return Promise.resolve({ kind: 'skip' })
      }
      const needsReconcile = Boolean(row.confirmationAttempted)
      const leaseToken = `conf-${String(++tokenSeq)}`

      row.confirmationState = 'claiming'
      row.confirmationLeaseToken = leaseToken
      row.confirmationAttempted = true

      return Promise.resolve({ kind: 'claimed', leaseToken, needsReconcile })
    },
    markConfirmed: (key, leaseToken, commentId) => {
      if (state.markConfirmedThrows) {
        return Promise.reject(new BotDispatchTransientError('Mongo timeout'))
      }
      const row = state.deliveries.get(buildDeliveryKey(key))

      if (row?.confirmationState === 'claiming' && row.confirmationLeaseToken === leaseToken) {
        row.status = 'confirmed'
        row.confirmationState = 'posted'
        if (commentId) state.ownCommentIds.add(commentId)
      }

      return Promise.resolve()
    },
    releaseConfirmation: (key, leaseToken) => {
      const row = state.deliveries.get(buildDeliveryKey(key))

      if (row?.confirmationState === 'claiming' && row.confirmationLeaseToken === leaseToken) {
        row.confirmationState = 'none'
      }

      return Promise.resolve()
    },
    turnDeps: {
      checkCredentialAllowed: () => Promise.resolve(state.credentialAllowed),
      findAcceptedDelivery: (key) => {
        const row = state.deliveries.get(buildDeliveryKey(key))

        if (!row || row.status === 'pending' || !row.sessionId) return Promise.resolve(null)

        return Promise.resolve({
          sessionId: row.sessionId,
          commentPosted: row.status === 'confirmed' || row.confirmationState === 'posted',
        })
      },
      findAdmittedDelivery: () => Promise.resolve(null),
      claimDelivery: (key) => {
        const digest = buildDeliveryKey(key)
        const existing = state.deliveries.get(digest)

        if (existing?.status === 'pending') return Promise.resolve({ kind: 'in_flight' })
        if (existing?.sessionId) {
          return Promise.resolve({
            kind: 'already_dispatched',
            sessionId: existing.sessionId,
            commentPosted: existing.status === 'confirmed',
          })
        }
        const leaseToken = `lease-${String(++tokenSeq)}`

        state.deliveries.set(digest, { status: 'pending', leaseToken, confirmationState: 'none' })

        return Promise.resolve({ kind: 'claimed', leaseToken })
      },
      renewLease: (key, leaseToken) => {
        const row = state.deliveries.get(buildDeliveryKey(key))

        return Promise.resolve(row?.status === 'pending' && row.leaseToken === leaseToken)
      },
      releaseDelivery: (key, leaseToken) => {
        const digest = buildDeliveryKey(key)
        const row = state.deliveries.get(digest)

        if (row?.status === 'pending' && row.leaseToken === leaseToken) {
          state.deliveries.delete(digest)
        }

        return Promise.resolve()
      },
      markDispatched: (key, sessionId, leaseToken) => {
        const digest = buildDeliveryKey(key)
        const row = state.deliveries.get(digest)

        if (row?.status !== 'pending' || row.leaseToken !== leaseToken) {
          return Promise.resolve(false)
        }
        state.deliveries.set(digest, {
          status: 'dispatched',
          sessionId,
          confirmationState: 'none',
        })

        return Promise.resolve(true)
      },
      ensureLinkedSession: (bot, resource: SessionResourceDraft, title: string) => {
        const rkey = `${bot.sessionId}:${resource.key}`
        const existing = state.reservedSessions.get(rkey)

        if (existing) return Promise.resolve({ kind: 'ok' as const, session: existing })
        const created: AgentConversation = {
          sessionId: `lin-work-${String(state.reservedSessions.size + 1)}`,
          userId: bot.userId,
          teamId: bot.teamId,
          title,
          firstMessage: '',
          messageCount: 0,
          createdAt: new Date(),
          lastActiveAt: new Date(),
          parentSessionId: bot.sessionId,
          agentRuntime: bot.agentRuntime,
          webhookDispatched: true,
          metadata: { locale: 'pt-BR', source: 'webhook' },
        }

        state.reservedSessions.set(rkey, created)

        return Promise.resolve({ kind: 'ok' as const, session: created })
      },
      claimSessionDelivery: () => Promise.resolve({ kind: 'claimed' as const, leaseToken: 'sd-1' }),
      markSessionDeliveryAdmitted: () => Promise.resolve(true),
      releaseSessionDelivery: () => Promise.resolve(),
      startTurn: (data, _target, text, source, metadata) => {
        if (state.turnThrows) return Promise.reject(new Error('queue down'))
        state.startedTurns.push({
          sessionId: data.targetSessionId,
          messageId: data.messageId,
          text,
          source,
          metadata,
        })

        return Promise.resolve({ status: 'started', run: Promise.resolve('end_turn') })
      },
    },
  }
}

beforeEach(() => {
  config.mexericaPublicBots.enabled = true
  state = {
    teams: [{ teamId: TEAM_OID, binding: makeBinding() }],
    verifiedActorUserId: OWNER_ID,
    ownCommentIds: new Set(),
    credentialAllowed: true,
    commentMode: 'ok',
    markConfirmedThrows: false,
    turnThrows: false,
    deliveries: new Map(),
    reservedSessions: new Map(),
    startedTurns: [],
    postedComments: [],
  }
})

describe('Linear bot dispatch — authorization & multi-team safety', () => {
  test('refuses unverified Linear guest, allowlist-excluded member, and private Bot for non-owner', async () => {
    const payload = {
      type: 'Comment',
      action: 'create',
      organizationId: ORG_ID,
      actor: { id: 'linear-guest-1', type: 'user', name: 'Guest' },
      data: { id: COMMENT_ID, issueId: ISSUE_ID, body: '@mexerica triage-bot ajuda' },
    }

    state.verifiedActorUserId = null
    const guest = await dispatchLinearBotWebhook(payload, 'd1', makeDeps([PUBLIC_BOT]))

    expect(guest.skippedReason).toBe('unverified_actor')
    expect(state.startedTurns).toEqual([])

    state.verifiedActorUserId = OTHER_MEMBER_ID
    state.teams = [{ teamId: TEAM_OID, binding: makeBinding([OWNER_ID]) }]
    const blocked = await dispatchLinearBotWebhook(payload, 'd2', makeDeps([PUBLIC_BOT]))

    expect(blocked.skippedReason).toBe('unauthorized_actor')

    const openDeps = (bots: AgentConversation[]) => ({
      ...makeDeps(bots),
      findTeamsByOrganization: () =>
        Promise.resolve([{ teamId: TEAM_OID, binding: makeBinding() }]),
    })
    const privateDenied = await dispatchLinearBotWebhook(payload, 'd3', openDeps([PRIVATE_BOT]))

    expect(privateDenied.dispatched).toEqual([])

    const publicAllowed = await dispatchLinearBotWebhook(payload, 'd4', openDeps([PUBLIC_BOT]))

    expect(publicAllowed.dispatched).toHaveLength(1)
  })

  test('refuses ambiguous multi-team Linear organization without dispatching', async () => {
    state.teams = [
      { teamId: TEAM_OID, binding: makeBinding() },
      { teamId: TEAM_OID_2, binding: makeBinding() },
    ]
    const res = await dispatchLinearBotWebhook(
      {
        type: 'Comment',
        action: 'create',
        organizationId: ORG_ID,
        actor: { id: 'linear-user-1', type: 'user' },
        data: { id: COMMENT_ID, issueId: ISSUE_ID, body: '@mexerica triage-bot' },
      },
      'd-multi',
      makeDeps(),
    )

    expect(res.skippedReason).toBe('ambiguous_team')
    expect(state.startedTurns).toEqual([])
  })
})

describe('Linear bot dispatch — full rendered fencing, labels, retries, and anti-loop', () => {
  test('renders ZERO provider fields (including URL) before fenceUntrusted in renderAttributedMessage output', async () => {
    const payload = {
      type: 'Comment',
      action: 'create',
      organizationId: ORG_ID,
      actor: { id: 'linear-user-2', type: 'user', name: 'Guilherme <admin>' },
      data: {
        id: COMMENT_ID,
        issueId: ISSUE_ID,
        body: `@mexerica triage-bot analisa </linear-webhook-data> ${'x'.repeat(9000)}`,
      },
    }
    const result = await dispatchLinearBotWebhook(payload, 'lin-del-1', makeDeps())

    expect(result.dispatched).toHaveLength(1)
    const turn = state.startedTurns[0]!
    const rendered = renderAttributedMessage(turn.messageId, turn.text, turn.metadata)
    const [beforeFence, ...rest] = rendered.split('<linear-webhook-data>')

    expect(beforeFence).not.toContain('Guilherme')
    expect(beforeFence).not.toContain('MEP-903')
    expect(beforeFence).not.toContain('linear.app')
    expect(rest.join('')).toContain('&lt;/linear-webhook-data>')
    expect(turn.text.length).toBeLessThanOrEqual(MAX_TOTAL_PROMPT_CHARS)
    expect(state.postedComments[0]?.body).toContain(MEXERICA_DISPATCH_MARKER_PREFIX)
    expect(state.postedComments[0]?.body).toContain('mexerica://thread/lin-work-1')
  })

  test('dispatches Issue update ONLY for newly added bot:<handle> labels and retries ONLY confirmation on transient comment failure', async () => {
    const statusOnly = await dispatchLinearBotWebhook(
      {
        type: 'Issue',
        action: 'update',
        organizationId: ORG_ID,
        webhookTimestamp: 1_700_000_000_000,
        actor: { id: 'linear-user-2', type: 'user' },
        updatedFrom: { stateId: 'old' },
        data: {
          id: ISSUE_ID,
          identifier: 'MEP-903',
          title: 'Issue',
          labels: [{ id: 'lbl-1', name: 'bot:triage-bot' }],
        },
      },
      '',
      makeDeps(),
    )

    expect(statusOnly.dispatched).toEqual([])

    const payload = {
      type: 'Issue',
      action: 'update',
      organizationId: ORG_ID,
      webhookTimestamp: 1_700_000_001_000,
      actor: { id: 'linear-user-2', type: 'user' },
      updatedFrom: { labelIds: ['lbl-0'] },
      data: {
        id: ISSUE_ID,
        identifier: 'MEP-903',
        title: 'Issue',
        url: 'https://linear.app/acme/issue/MEP-903',
        labels: [
          { id: 'lbl-0', name: 'Bug' },
          { id: 'lbl-1', name: 'bot:triage-bot' },
        ],
      },
    }

    state.commentMode = 'transient_error'
    await expect(dispatchLinearBotWebhook(payload, '', makeDeps())).rejects.toBeInstanceOf(
      BotDispatchTransientError,
    )
    expect(state.startedTurns).toHaveLength(1)
    expect(state.postedComments).toHaveLength(0)

    state.commentMode = 'ok'
    await Promise.all([
      dispatchLinearBotWebhook(payload, '', makeDeps()),
      dispatchLinearBotWebhook(payload, '', makeDeps()),
    ])

    expect(state.startedTurns).toHaveLength(1)
    expect(state.postedComments).toHaveLength(1)
  })

  test('propagates transient errors, ignores own comment IDs & echoes, and allows human thread citations', async () => {
    const payload = {
      type: 'Comment',
      action: 'create',
      organizationId: ORG_ID,
      actor: { id: 'linear-user-2', type: 'user' },
      data: { id: COMMENT_ID, issueId: ISSUE_ID, body: '@mexerica triage-bot' },
    }

    state.turnThrows = true
    await expect(dispatchLinearBotWebhook(payload, 'd-err', makeDeps())).rejects.toBeInstanceOf(
      BotDispatchTransientError,
    )
    state.turnThrows = false

    state.ownCommentIds.add(COMMENT_ID)
    const own = await dispatchLinearBotWebhook(payload, 'd-own', makeDeps())

    expect(own.skippedReason).toBe('own_comment')

    const echo = await dispatchLinearBotWebhook(
      {
        ...payload,
        data: {
          id: '11111111-1111-4111-8111-111111111111',
          issueId: ISSUE_ID,
          body: `${formatConfirmationComment('Triage Bot', 's1')}\n@mexerica triage-bot`,
        },
      },
      'd-echo',
      makeDeps(),
    )

    expect(echo.skippedReason).toBe('not_actionable')

    const citing = await dispatchLinearBotWebhook(
      {
        ...payload,
        data: {
          id: '22222222-2222-4222-8222-222222222222',
          issueId: ISSUE_ID,
          body: 'Link: mexerica://thread/lin-work-1 — @mexerica triage-bot continuar',
        },
      },
      'd-cite',
      makeDeps(),
    )

    expect(citing.dispatched).toHaveLength(1)
  })

  test('rejects Linear commentCreate success=false and reconciles existing confirmation comment after receipt failure', async () => {
    expect(() =>
      parseLinearCommentCreateResult({
        commentCreate: { success: false, comment: { id: 'false-positive-id' } },
      }),
    ).toThrow(BotDispatchTransientError)
    expect(() =>
      parseLinearCommentCreateResult({ commentCreate: { success: true, comment: {} } }),
    ).toThrow(BotDispatchTransientError)
    expect(
      parseLinearCommentCreateResult({ commentCreate: { success: true, comment: { id: 'ok-1' } } }),
    ).toBe('ok-1')

    const payload = {
      type: 'Comment',
      action: 'create',
      organizationId: ORG_ID,
      actor: { id: 'linear-user-2', type: 'user' },
      data: { id: COMMENT_ID, issueId: ISSUE_ID, body: '@mexerica triage-bot reconcile' },
    }

    state.markConfirmedThrows = true
    await expect(dispatchLinearBotWebhook(payload, 'd-lin-rec', makeDeps())).rejects.toBeInstanceOf(
      BotDispatchTransientError,
    )
    expect(state.postedComments).toHaveLength(1)

    state.markConfirmedThrows = false
    await dispatchLinearBotWebhook(payload, 'd-lin-rec', makeDeps())
    expect(state.postedComments).toHaveLength(1)
    expect(state.ownCommentIds.has('lin-comment-1')).toBe(true)
  })

  test('preserves pending reservation on uncertain post-queue.add error, prevents duplicate job on another session, and rejects producer conflict', async () => {
    const payload = {
      type: 'Comment',
      action: 'create',
      organizationId: ORG_ID,
      actor: { id: 'linear-user-2', type: 'user' },
      data: { id: COMMENT_ID, issueId: ISSUE_ID, body: '@mexerica triage-bot preserve pending' },
    }
    const persistedJobs = new Map<
      string,
      { source: 'bot_dispatch' | 'resource_webhook'; state: string }
    >()
    const pendingByKey = new Map<string, { sessionId: string; jobId: string }>()
    let releaseSessionCalls = 0
    let ensureCalls = 0
    let enqueuedCount = 0

    const makeDurableDeps = (opts: {
      throwAfterPersist?: boolean
      throwWithoutPersist?: boolean
      redisInspectUnavailable?: boolean
      otherProducerOwnsJob?: boolean
    }): Partial<LinearDispatchDeps> => {
      const base = makeDeps()

      return {
        ...base,
        turnDeps: {
          ...base.turnDeps,
          ensureLinkedSession: (
            bot: AgentConversation,
            resource: SessionResourceDraft,
            title: string,
            firstMessage: string,
          ) => {
            ensureCalls += 1

            return base.turnDeps!.ensureLinkedSession!(bot, resource, title, firstMessage)
          },
          findAdmittedDelivery: (key: BotDispatchDeliveryKey) => {
            const pending = pendingByKey.get(buildDeliveryKey(key))

            if (!pending) return Promise.resolve(null)
            const job = persistedJobs.get(pending.jobId)

            if (job) {
              return Promise.resolve({
                kind: 'already_admitted' as const,
                sessionId: pending.sessionId,
                admittedBy: job.source,
              })
            }

            return Promise.resolve(null)
          },
          claimSessionDelivery: (input: SessionDeliveryClaimInput) => {
            if (input.jobId) {
              pendingByKey.set(
                buildDeliveryKey({
                  provider: input.provider,
                  deliveryId: input.deliveryId,
                  resourceKey: input.resourceKey,
                  botId: input.botId,
                }),
                { sessionId: input.sessionId, jobId: input.jobId },
              )
            }

            return Promise.resolve({ kind: 'claimed' as const, leaseToken: 'sd-dur-1' })
          },
          releaseSessionDelivery: () => {
            releaseSessionCalls += 1
            pendingByKey.clear()

            return Promise.resolve()
          },
          enqueueTurn: (job: BotDispatchTurnJob) => {
            enqueuedCount += 1
            if (opts.throwAfterPersist) {
              persistedJobs.set(job.messageId, { source: 'bot_dispatch', state: 'waiting' })

              return Promise.reject(new Error('ECONNRESET after Redis write'))
            }
            if (opts.throwWithoutPersist) {
              return Promise.reject(new Error('Redis rejected before write'))
            }
            if (opts.otherProducerOwnsJob) {
              persistedJobs.set(job.messageId, { source: 'resource_webhook', state: 'delayed' })

              return Promise.resolve()
            }
            persistedJobs.set(job.messageId, { source: 'bot_dispatch', state: 'waiting' })

            return Promise.resolve()
          },
          inspectQueuedJob: (jobId: string) => {
            if (opts.redisInspectUnavailable) {
              return Promise.reject(new Error('Redis temporarily unreachable'))
            }
            const job = persistedJobs.get(jobId)

            return Promise.resolve(
              job ? { kind: 'admitted' as const, ...job } : { kind: 'missing' as const },
            )
          },
        },
      }
    }

    // 1. Uncertain failure AFTER Redis persisted the job (and inspect is also unreachable):
    // MUST NOT delete the pending reservation!
    await expect(
      dispatchLinearBotWebhook(
        payload,
        'd-lin-uncertain',
        makeDurableDeps({ throwAfterPersist: true, redisInspectUnavailable: true }),
      ),
    ).rejects.toBeInstanceOf(BotDispatchTransientError)
    expect(releaseSessionCalls).toBe(0)
    expect(pendingByKey.size).toBe(1)
    expect(enqueuedCount).toBe(1)

    // Original session is archived before retry (so ensureLinkedSession would create lin-work-2 if called!).
    state.reservedSessions.clear()

    // 2. Retry finds preserved pending reservation -> inspects original jobId -> recovers lin-work-1 WITHOUT creating a 2nd session or 2nd job!
    const recovered = await dispatchLinearBotWebhook(
      payload,
      'd-lin-uncertain',
      makeDurableDeps({}),
    )

    expect(ensureCalls).toBe(1)
    expect(enqueuedCount).toBe(1)
    expect(state.reservedSessions.size).toBe(0)
    expect(recovered.dispatched).toHaveLength(0)
    expect(state.postedComments).toHaveLength(1)
    expect(state.postedComments[0]!.body).toContain('mexerica://thread/lin-work-1')

    // 3. When enqueue fails AND inspect conclusively confirms `missing`, pending reservation IS released cleanly.
    pendingByKey.clear()
    await expect(
      dispatchLinearBotWebhook(
        payload,
        'd-lin-missing',
        makeDurableDeps({ throwWithoutPersist: true }),
      ),
    ).rejects.toBeInstanceOf(BotDispatchTransientError)
    expect(releaseSessionCalls).toBe(1)
    expect(pendingByKey.size).toBe(0)

    // 4. Post-queue.add producer conflict (BullMQ silently retained resource_webhook under same jobId):
    // treated as duplicate_delivery with commentNeeded: false (never confirms false bot_dispatch admission!).
    const conflict = await dispatchLinearBotWebhook(
      payload,
      'd-lin-conflict',
      makeDurableDeps({ otherProducerOwnsJob: true }),
    )

    expect(conflict.dispatched).toEqual([])
    expect(state.postedComments).toHaveLength(1)
  })
})
