import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { buildDeliveryKey } from './idempotency'
import { dispatchLinearBotWebhook } from './linear-dispatch'
import { formatConfirmationComment, MEXERICA_DISPATCH_MARKER } from './parser'

import type { LinearDispatchDeps } from './linear-dispatch'
import type { SessionResourceDraft } from './session'
import type { AgentConversation } from '@/lib/agent/db'
import type { LinearWorkspaceBinding } from '@/models'

const TEAM_OID = new ObjectId('65f000000000000000000002')
const BINDING_OID = new ObjectId('65f000000000000000000099')
const ORG_ID = 'org-linear-1'
const ISSUE_ID = '2c0899b2-0284-45ed-9bc8-bd3a1ecf4882'
const COMMENT_ID = '8f31d81c-97c3-4781-9f36-6d2f8484f011'
const VIEWER_ID = 'linear-viewer-1'

const BINDING = {
  id: BINDING_OID,
  label: 'Acme Linear',
  workspaceId: ORG_ID,
  workspaceName: 'Acme',
  organizationUrlKey: 'acme',
  accountId: VIEWER_ID,
  accountName: 'Admin',
  scope: 'read write',
  encryptedAccessToken: { v: 1, iv: '', tag: '', ciphertext: '' },
  createdAt: new Date(),
} as unknown as LinearWorkspaceBinding

const BOT: AgentConversation = {
  sessionId: 'bot-triage-1',
  userId: 'user-owner',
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

type State = {
  credentialAllowed: boolean
  commentFails: boolean
  claimedKeys: Set<string>
  createdSessions: { botId: string; resource: SessionResourceDraft; title: string }[]
  startedTurns: { sessionId: string; text: string; source: string; senderId: string }[]
  postedComments: { issueId: string; body: string }[]
}

let state: State

function makeDeps(bots: AgentConversation[] = [BOT]): Partial<LinearDispatchDeps> {
  return {
    findTeamsByOrganization: () => Promise.resolve([{ teamId: TEAM_OID, binding: BINDING }]),
    fetchIssueSnapshot: () =>
      Promise.resolve({
        identifier: 'MEP-903',
        title: 'Webhook bot dispatch',
        url: 'https://linear.app/acme/issue/MEP-903',
        stateName: 'In Progress',
        stateType: 'started',
      }),
    listTeamBots: () => Promise.resolve(bots),
    postComment: (_teamId, _binding, issueId, body) => {
      if (state.commentFails) return Promise.reject(new Error('Linear 502'))
      state.postedComments.push({ issueId, body })

      return Promise.resolve()
    },
    turnDeps: {
      checkCredentialAllowed: () => Promise.resolve(state.credentialAllowed),
      claimDelivery: (key) => {
        const digest = buildDeliveryKey(key)

        if (state.claimedKeys.has(digest)) return Promise.resolve(false)
        state.claimedKeys.add(digest)

        return Promise.resolve(true)
      },
      releaseDelivery: (key) => {
        state.claimedKeys.delete(buildDeliveryKey(key))

        return Promise.resolve()
      },
      recordDeliverySession: () => Promise.resolve(),
      findExistingSession: () => Promise.resolve(null),
      createLinkedSession: (bot, resource, title) => {
        const created: AgentConversation = {
          sessionId: `lin-work-${String(state.createdSessions.length + 1)}`,
          userId: bot.userId,
          teamId: bot.teamId,
          parentSessionId: bot.sessionId,
          title,
          firstMessage: '',
          messageCount: 0,
          createdAt: new Date(),
          lastActiveAt: new Date(),
          linkedResources: [{ ...resource, id: 'lres-1', linkedAt: new Date().toISOString() }],
          metadata: { source: 'webhook' },
        }

        state.createdSessions.push({ botId: bot.sessionId, resource, title })

        return Promise.resolve(created)
      },
      startTurn: (data, _target, text, source, metadata) => {
        state.startedTurns.push({
          sessionId: data.targetSessionId,
          text,
          source,
          senderId: metadata.sender.id,
        })

        return Promise.resolve({ status: 'started', run: Promise.resolve('stop') })
      },
    },
  }
}

beforeEach(() => {
  state = {
    credentialAllowed: true,
    commentFails: false,
    claimedKeys: new Set(),
    createdSessions: [],
    startedTurns: [],
    postedComments: [],
  }
})

describe('Linear bot dispatch', () => {
  test('dispatches Comment create mention, links linear/<bindingId>/<issueId>, fences data, and posts commentCreate', async () => {
    const payload = {
      type: 'Comment',
      action: 'create',
      organizationId: ORG_ID,
      webhookId: 'wh-1',
      actor: { id: 'linear-user-2', type: 'user', name: 'Guilherme' },
      data: {
        id: COMMENT_ID,
        issueId: ISSUE_ID,
        body: '@mexerica triage-bot analisa <tag>isso</tag>',
      },
    }
    const result = await dispatchLinearBotWebhook(payload, 'lin-del-1', makeDeps())

    expect(result.dispatched).toEqual([
      {
        teamId: TEAM_OID.toHexString(),
        botId: 'bot-triage-1',
        sessionId: 'lin-work-1',
        handle: 'triage-bot',
      },
    ])
    expect(state.createdSessions[0]?.resource.key).toBe(
      `linear/${BINDING_OID.toHexString()}/${ISSUE_ID}`,
    )
    expect(state.startedTurns[0]?.source).toBe('agent.resource')
    expect(state.startedTurns[0]?.senderId).toBe('mexerica-webhook:linear')
    expect(state.startedTurns[0]?.text).toContain('<linear-webhook-data>')
    expect(state.startedTurns[0]?.text).toContain('&lt;tag>isso&lt;/tag>')
    expect(state.postedComments).toHaveLength(1)
    expect(state.postedComments[0]?.issueId).toBe(ISSUE_ID)
    expect(state.postedComments[0]?.body).toContain(MEXERICA_DISPATCH_MARKER)
    expect(state.postedComments[0]?.body).toContain('mexerica://thread/lin-work-1')
  })

  test('dispatches Issue update ONLY when bot:<handle> label is newly added', async () => {
    const statusOnly = await dispatchLinearBotWebhook(
      {
        type: 'Issue',
        action: 'update',
        organizationId: ORG_ID,
        webhookId: 'wh-1',
        webhookTimestamp: 1_700_000_000_000,
        actor: { id: 'linear-user-2', type: 'user', name: 'Ana' },
        updatedFrom: { stateId: 'old-state' },
        data: {
          id: ISSUE_ID,
          identifier: 'MEP-903',
          title: 'Issue title',
          url: 'https://linear.app/acme/issue/MEP-903',
          labels: [{ id: 'lbl-1', name: 'bot:triage-bot' }],
        },
      },
      '',
      makeDeps(),
    )

    expect(statusOnly.dispatched).toEqual([])

    const labelAdded = await dispatchLinearBotWebhook(
      {
        type: 'Issue',
        action: 'update',
        organizationId: ORG_ID,
        webhookId: 'wh-1',
        webhookTimestamp: 1_700_000_001_000,
        actor: { id: 'linear-user-2', type: 'user', name: 'Ana' },
        updatedFrom: { labelIds: ['lbl-0'] },
        data: {
          id: ISSUE_ID,
          identifier: 'MEP-903',
          title: 'Issue title',
          url: 'https://linear.app/acme/issue/MEP-903',
          state: { name: 'Todo', type: 'unstarted' },
          labels: [
            { id: 'lbl-0', name: 'Bug' },
            { id: 'lbl-1', name: 'bot:triage-bot' },
          ],
        },
      },
      '',
      makeDeps(),
    )

    expect(labelAdded.dispatched).toHaveLength(1)
    expect(state.postedComments).toHaveLength(1)
  })

  test('dispatches Issue create with label or mention and deduplicates retries', async () => {
    const payload = {
      type: 'Issue',
      action: 'create',
      organizationId: ORG_ID,
      webhookId: 'wh-1',
      actor: { id: 'linear-user-2', type: 'user', name: 'Ana' },
      data: {
        id: ISSUE_ID,
        identifier: 'MEP-903',
        title: 'New issue',
        description: 'Check this',
        url: 'https://linear.app/acme/issue/MEP-903',
        labels: [{ id: 'lbl-1', name: 'bot:triage-bot' }],
      },
    }

    const first = await dispatchLinearBotWebhook(payload, '', makeDeps())
    const retry = await dispatchLinearBotWebhook(payload, '', makeDeps())

    expect(first.dispatched).toHaveLength(1)
    expect(retry.dispatched).toEqual([])
    expect(state.startedTurns).toHaveLength(1)
    expect(state.postedComments).toHaveLength(1)
  })

  test('ignores bot/app actors, unattributed viewer echoes, and Mexerica-marked comments', async () => {
    for (const payload of [
      {
        type: 'Comment',
        action: 'create',
        organizationId: ORG_ID,
        actor: { id: 'app-1', type: 'application' },
        data: { id: COMMENT_ID, issueId: ISSUE_ID, body: '@mexerica triage-bot' },
      },
      {
        type: 'Comment',
        action: 'create',
        organizationId: ORG_ID,
        data: {
          id: COMMENT_ID,
          issueId: ISSUE_ID,
          userId: VIEWER_ID,
          body: '@mexerica triage-bot',
        },
      },
      {
        type: 'Comment',
        action: 'create',
        organizationId: ORG_ID,
        actor: { id: 'linear-user-2', type: 'user' },
        data: {
          id: COMMENT_ID,
          issueId: ISSUE_ID,
          body: `${formatConfirmationComment('Triage Bot', 's1')}\n@mexerica triage-bot`,
        },
      },
    ]) {
      const res = await dispatchLinearBotWebhook(payload, 'del-loop', makeDeps())

      expect(res.dispatched).toEqual([])
    }
    expect(state.startedTurns).toEqual([])
  })

  test('respects credential denial and stays resilient if commentCreate fails', async () => {
    const payload = {
      type: 'Comment',
      action: 'create',
      organizationId: ORG_ID,
      actor: { id: 'linear-user-2', type: 'user' },
      data: { id: COMMENT_ID, issueId: ISSUE_ID, body: '@mexerica triage-bot go' },
    }

    state.credentialAllowed = false
    const denied = await dispatchLinearBotWebhook(payload, 'del-1', makeDeps())

    expect(denied.dispatched).toEqual([])

    state.credentialAllowed = true
    state.commentFails = true
    const ok = await dispatchLinearBotWebhook(payload, 'del-2', makeDeps())

    expect(ok.dispatched).toHaveLength(1)
    expect(state.startedTurns).toHaveLength(1)
    expect(state.postedComments).toEqual([])
  })
})
