import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { readableConversationScope } from '@/lib/agent/db/access'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'

import {
  authorizeWebhookDelivery,
  effectiveWebhookPrincipal,
  summarizeWebhookAuthorization,
} from './authorization'

import type { TeamWebhook, WebhookDelivery } from '@/lib/webhooks/store'

let membershipRole: 'ADMINISTRATOR' | 'EDITOR' | 'VIEWER' | null = 'ADMINISTRATOR'
let lastCheckedTeamId: string | undefined
let conversationRecord: {
  sessionId: string
  userId: string
  teamId?: string
  generalAccess?: 'none' | 'view' | 'reply'
  participantIds?: string[]
  kind?: string
  avatar?: string
} | null = null

useIdentity({
  getTeamMembership: async () => (membershipRole ? { role: membershipRole } : null),
})

useAgentDb({
  getReadableConversation: async (_sessionId, viewerUserId, teamId) => {
    lastCheckedTeamId = teamId
    if (!conversationRecord) return null
    const filter = readableConversationScope(
      { sessionId: conversationRecord.sessionId },
      viewerUserId,
      teamId,
    )

    if ('teamId' in filter && conversationRecord.teamId !== filter.teamId) return null
    if (conversationRecord.userId === viewerUserId) return conversationRecord as never
    if (!teamId) return null
    if (conversationRecord.kind !== 'channel' && conversationRecord.avatar !== undefined)
      return null
    const invited = conversationRecord.participantIds?.includes(viewerUserId) ?? false
    const general = conversationRecord.generalAccess ?? 'reply'

    if (!invited && general === 'none') return null

    return conversationRecord as never
  },
})

const now = new Date('2026-06-01T12:00:00Z')
const hookId = new ObjectId()

function makeHook(overrides: Partial<TeamWebhook> = {}): TeamWebhook {
  return {
    _id: hookId,
    teamId: 'team-1',
    name: 'Ops',
    url: 'https://hooks.example.com/events',
    events: ['session.turn.completed'],
    headers: [],
    enabled: true,
    createdBy: 'admin-1',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function makeDelivery(overrides: Partial<WebhookDelivery> = {}): WebhookDelivery {
  return {
    _id: 'evt_1',
    webhookId: hookId,
    teamId: 'team-1',
    sessionId: 'sess-1',
    state: 'pending',
    attempts: 0,
    nextAttemptAt: now,
    createdAt: now,
    ...overrides,
  }
}

beforeEach(() => {
  membershipRole = 'ADMINISTRATOR'
  lastCheckedTeamId = undefined
  conversationRecord = {
    sessionId: 'sess-1',
    userId: 'other-user',
    teamId: 'team-1',
    generalAccess: 'view',
  }
})

describe('webhook delivery authorization (MEP-296)', () => {
  test('allows shared team sessions and passes hook.teamId to getReadableConversation', async () => {
    const result = await authorizeWebhookDelivery(makeHook(), makeDelivery())

    expect(result).toEqual({ ok: true, principal: 'admin-1' })
    expect(lastCheckedTeamId).toBe('team-1')
  })

  test('blocks private sessions and another user Bots', async () => {
    conversationRecord = {
      sessionId: 'sess-1',
      userId: 'other-user',
      teamId: 'team-1',
      generalAccess: 'none',
    }
    expect(await authorizeWebhookDelivery(makeHook(), makeDelivery())).toEqual({
      ok: false,
      reason: 'The endpoint creator cannot read this session.',
    })

    conversationRecord = {
      sessionId: 'sess-1',
      userId: 'other-user',
      teamId: 'team-1',
      generalAccess: 'view',
      avatar: '07-ada',
    }
    expect(await authorizeWebhookDelivery(makeHook(), makeDelivery())).toEqual({
      ok: false,
      reason: 'The endpoint creator cannot read this session.',
    })

    conversationRecord = {
      sessionId: 'sess-1',
      userId: 'other-user',
      teamId: 'team-1',
      generalAccess: 'none',
      participantIds: ['admin-1'],
    }
    expect(await authorizeWebhookDelivery(makeHook(), makeDelivery())).toEqual({
      ok: true,
      principal: 'admin-1',
    })
    expect(
      await authorizeWebhookDelivery(makeHook({ scope: 'team' }), makeDelivery({ via: 'team' })),
    ).toEqual({
      ok: false,
      reason: 'Private sessions and Bots are excluded from team-wide webhooks.',
    })
  })

  test('rejects disabled hooks, cross-team deliveries, unsubscribed types, and demoted admins', async () => {
    expect(await authorizeWebhookDelivery(makeHook({ enabled: false }), makeDelivery())).toEqual({
      ok: false,
      reason: 'The endpoint is disabled.',
    })

    expect(await authorizeWebhookDelivery(makeHook(), makeDelivery({ teamId: 'team-2' }))).toEqual({
      ok: false,
      reason: 'The endpoint does not belong to this team.',
    })

    expect(
      await authorizeWebhookDelivery(
        makeHook({ events: ['task.reported'] }),
        makeDelivery({ type: 'session.turn.completed' }),
      ),
    ).toEqual({ ok: false, reason: 'Not subscribed.' })

    membershipRole = 'EDITOR'
    expect(await authorizeWebhookDelivery(makeHook(), makeDelivery())).toEqual({
      ok: false,
      reason: 'The endpoint creator is no longer a team administrator.',
    })

    membershipRole = null
    expect(await authorizeWebhookDelivery(makeHook(), makeDelivery())).toEqual({
      ok: false,
      reason: 'The endpoint creator is no longer a team administrator.',
    })
  })

  test('uses authorizedBy over createdBy when reauthorized and summarizes member status', async () => {
    const hook = makeHook({ createdBy: 'old-admin', authorizedBy: 'new-admin' })

    expect(effectiveWebhookPrincipal(hook)).toBe('new-admin')
    expect(await authorizeWebhookDelivery(hook, makeDelivery())).toEqual({
      ok: true,
      principal: 'new-admin',
    })

    expect(
      summarizeWebhookAuthorization(hook, [
        { id: 'old-admin', role: 'VIEWER' },
        { id: 'new-admin', role: 'ADMINISTRATOR' },
      ]),
    ).toBe(true)
    expect(summarizeWebhookAuthorization(hook, [{ id: 'new-admin', role: 'EDITOR' }])).toBe(false)
  })

  test('team-wide deliveries exclude principal-owned private sessions and Bots, and stop when switched to session scope', async () => {
    const teamHook = makeHook({ scope: 'team' })
    const teamDelivery = makeDelivery({ via: 'team' })

    conversationRecord = {
      sessionId: 'sess-1',
      userId: 'admin-1',
      teamId: 'team-1',
      generalAccess: 'none',
    }
    expect(await authorizeWebhookDelivery(teamHook, teamDelivery)).toEqual({
      ok: false,
      reason: 'Private sessions and Bots are excluded from team-wide webhooks.',
    })
    expect(await authorizeWebhookDelivery(teamHook, makeDelivery({ via: 'session' }))).toEqual({
      ok: true,
      principal: 'admin-1',
    })

    conversationRecord = {
      sessionId: 'sess-1',
      userId: 'admin-1',
      teamId: 'team-1',
      generalAccess: 'view',
      avatar: '07-ada',
    }
    expect(await authorizeWebhookDelivery(teamHook, teamDelivery)).toEqual({
      ok: false,
      reason: 'Private sessions and Bots are excluded from team-wide webhooks.',
    })

    conversationRecord = {
      sessionId: 'sess-1',
      userId: 'other-user',
      teamId: 'team-1',
      generalAccess: 'view',
    }
    expect(await authorizeWebhookDelivery(makeHook({ scope: 'session' }), teamDelivery)).toEqual({
      ok: false,
      reason: 'The endpoint is no longer team-wide.',
    })
  })
})
