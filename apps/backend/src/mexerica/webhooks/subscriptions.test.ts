import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { useDb } from '@/lib/test/doubles/db'

import { resolveWebhookTargets, sanitizeWebhookNotificationParams } from './subscriptions'

type Doc = Record<string, unknown>
const tables = new Map<string, Doc[]>()
const table = (name: string) => {
  const rows = tables.get(name) ?? []

  tables.set(name, rows)

  return rows
}

function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([field, want]) => {
    if (Array.isArray(doc[field]) && typeof want === 'string') {
      return (doc[field] as unknown[]).includes(want)
    }

    return String(doc[field]) === String(want)
  })
}

useDb({
  db: () =>
    ({
      collection: (name: string) => {
        const rows = table(name)

        return {
          findOne: async (filter: Doc) => rows.find((row) => matches(row, filter)) ?? null,
          find: (filter: Doc) => {
            let found = rows.filter((row) => matches(row, filter))
            const cursor = {
              limit: (n: number) => {
                found = found.slice(0, n)

                return cursor
              },
              toArray: async () => found,
            }

            return cursor
          },
        }
      },
    }) as never,
})

beforeEach(() => {
  tables.clear()
})

describe('webhook subscriptions & target resolution', () => {
  test('session-scoped hooks preserve #4747/#4928/#4972 isolation', async () => {
    const hookId = new ObjectId()

    table('team_webhooks').push({
      _id: hookId,
      teamId: 'team-1',
      scope: 'session',
      enabled: true,
      events: ['session.turn.completed'],
    })
    table('agent_conversations').push(
      { sessionId: 'root', teamId: 'team-1', webhookId: hookId.toHexString() },
      { sessionId: 'task', teamId: 'team-1', parentSessionId: 'root' },
      { sessionId: 'bot', teamId: 'team-1', parentSessionId: 'root', avatar: '07-ada' },
      { sessionId: 'plain', teamId: 'team-1' },
      { sessionId: 'slack', teamId: 'team-1', external: 'slack', webhookId: hookId.toHexString() },
    )

    expect(await resolveWebhookTargets('root')).toEqual({
      teamId: 'team-1',
      targets: [{ webhookId: hookId, via: 'session' }],
    })
    expect(await resolveWebhookTargets('task')).toEqual({
      teamId: 'team-1',
      targets: [{ webhookId: hookId, via: 'session' }],
    })
    expect(await resolveWebhookTargets('bot')).toBeNull()
    expect(await resolveWebhookTargets('plain')).toBeNull()
    expect(await resolveWebhookTargets('slack')).toBeNull()
  })

  test('team-scoped hooks fan out to shared sessions, preserve session precedence, and skip private/Bot sessions', async () => {
    const sessionAndTeamHook = new ObjectId()
    const teamTaskHook = new ObjectId()
    const disabledTeamHook = new ObjectId()

    table('team_webhooks').push(
      {
        _id: sessionAndTeamHook,
        teamId: 'team-1',
        scope: 'team',
        enabled: true,
        events: ['session.turn.completed', 'task.reported'],
      },
      {
        _id: teamTaskHook,
        teamId: 'team-1',
        scope: 'team',
        enabled: true,
        events: ['task.reported'],
      },
      {
        _id: disabledTeamHook,
        teamId: 'team-1',
        scope: 'team',
        enabled: false,
        events: ['session.turn.completed', 'task.reported'],
      },
    )
    table('agent_conversations').push(
      {
        sessionId: 'bound-sess',
        teamId: 'team-1',
        webhookId: sessionAndTeamHook.toHexString(),
      },
      { sessionId: 'plain-sess', teamId: 'team-1', generalAccess: 'view' },
      { sessionId: 'private-sess', teamId: 'team-1', generalAccess: 'none' },
      {
        sessionId: 'invited-sess',
        teamId: 'team-1',
        generalAccess: 'none',
        participantIds: ['admin-1'],
      },
      {
        sessionId: 'team-bot',
        teamId: 'team-1',
        generalAccess: 'view',
        avatar: '07-ada',
      },
    )

    const resolvedBound = await resolveWebhookTargets('bound-sess', 'task.reported')

    expect(resolvedBound?.targets).toEqual([
      { webhookId: sessionAndTeamHook, via: 'session' },
      { webhookId: teamTaskHook, via: 'team' },
    ])

    const resolvedPlainTurn = await resolveWebhookTargets('plain-sess', 'session.turn.completed')

    expect(resolvedPlainTurn?.targets).toEqual([{ webhookId: sessionAndTeamHook, via: 'team' }])

    expect(await resolveWebhookTargets('private-sess', 'session.turn.completed')).toBeNull()
    expect(await resolveWebhookTargets('team-bot', 'session.turn.completed')).toBeNull()
    expect(await resolveWebhookTargets('invited-sess', 'session.turn.completed')).toEqual({
      teamId: 'team-1',
      targets: [{ webhookId: sessionAndTeamHook, via: 'team' }],
    })
  })

  test('sanitizes raw tool arguments from tool_authorization requests', () => {
    const sanitized = sanitizeWebhookNotificationParams({
      session_id: 'sess-1',
      status: 'waiting_for_input',
      requests: [
        {
          request_id: 'req-1',
          category: 'tool_authorization',
          tool: 'bash',
          input: { command: 'export SECRET=123' },
          asked_at: '2026-06-01T12:00:00.000Z',
        },
        {
          request_id: 'req-2',
          category: 'question',
          question: 'Proceed?',
          asked_at: '2026-06-01T12:00:00.000Z',
        },
      ],
    })

    expect(sanitized.requests).toEqual([
      {
        request_id: 'req-1',
        category: 'tool_authorization',
        tool: 'bash',
        asked_at: '2026-06-01T12:00:00.000Z',
      },
      {
        request_id: 'req-2',
        category: 'question',
        question: 'Proceed?',
        asked_at: '2026-06-01T12:00:00.000Z',
      },
    ])
  })
})
