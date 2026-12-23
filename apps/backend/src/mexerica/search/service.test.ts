// Original clean-room tests for Mexerica (MEP-898).
import { describe, expect, test } from 'bun:test'

import { searchTeamMessages } from './service'

import type { MessageSearchDoc } from './types'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

type ConvRow = Partial<AgentConversation> & { sessionId: string; userId: string }

function matchesFilter(doc: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$and' && Array.isArray(cond)) {
      if (!cond.every((sub) => matchesFilter(doc, sub as Record<string, unknown>))) return false
      continue
    }
    if (key === '$or' && Array.isArray(cond)) {
      if (!cond.some((sub) => matchesFilter(doc, sub as Record<string, unknown>))) return false
      continue
    }
    if (key === '$nor' && Array.isArray(cond)) {
      if (cond.some((sub) => matchesFilter(doc, sub as Record<string, unknown>))) return false
      continue
    }
    if (key === '$text') continue
    if (key === 'sessionId' && cond && typeof cond === 'object' && '$in' in cond) {
      if (!(cond as { $in: string[] }).$in.includes(doc.sessionId as string)) return false
      continue
    }
    const value = key.includes('.')
      ? key
          .split('.')
          .reduce<unknown>(
            (acc, part) =>
              (Array.isArray(acc) ? acc[0] : (acc as Record<string, unknown> | undefined))?.[part],
            doc,
          )
      : doc[key]

    if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
      const obj = cond as Record<string, unknown>

      if ('$exists' in obj) {
        const exists = value !== undefined

        if (obj.$exists !== exists) return false
      }
      if ('$nin' in obj && (obj.$nin as unknown[]).includes(value)) return false
      if (
        '$elemMatch' in obj &&
        !(value as Record<string, unknown>[]).some((entry) =>
          matchesFilter(entry, obj.$elemMatch as Record<string, unknown>),
        )
      )
        return false
      if ('$ne' in obj && value === obj.$ne) return false
      if ('$in' in obj && Array.isArray(obj.$in) && !obj.$in.includes(value)) return false
      continue
    }
    if (Array.isArray(value)) {
      if (!value.includes(cond)) return false
    } else if (value !== cond) {
      return false
    }
  }

  return true
}

function makeCursor(items: Record<string, unknown>[]) {
  let limitVal = items.length
  let skipVal = 0

  const api = {
    sort: () => api,
    skip: (n: number) => {
      skipVal = n

      return api
    },
    limit: (n: number) => {
      limitVal = n

      return api
    },
    toArray: async () => items.slice(skipVal, skipVal + limitVal),
  }

  return api
}

function makeDeps(args: {
  conversations: ConvRow[]
  indexDocs: (MessageSearchDoc & { score?: number })[]
  liveMessages: Pick<AgentMessage, 'sessionId' | 'messageId'>[]
  onScheduleDelete?: (payload: {
    sessionId: string
    teamId?: string
    messageIds?: string[]
  }) => void
}) {
  return {
    conversationsCollection: () =>
      ({
        find: (filter: Record<string, unknown>) =>
          makeCursor(
            args.conversations.filter((c) => matchesFilter(c as Record<string, unknown>, filter)),
          ),
      }) as never,
    messageSearchIndexCollection: () =>
      ({
        find: (filter: Record<string, unknown>) =>
          makeCursor(
            args.indexDocs.filter((d) =>
              matchesFilter(d as unknown as Record<string, unknown>, filter),
            ),
          ),
      }) as never,
    messagesCollection: () =>
      ({
        find: (filter: Record<string, unknown>) =>
          makeCursor(
            args.liveMessages.filter((m) => matchesFilter(m as Record<string, unknown>, filter)),
          ),
      }) as never,
    isBackfillPending: async () => false,
    scheduleDelete: args.onScheduleDelete ?? (() => {}),
  }
}

function makeDoc(
  partial: Partial<MessageSearchDoc> & {
    sessionId: string
    messageId: string
    teamId?: string
    score?: number
  },
): MessageSearchDoc & { score: number } {
  return {
    _id: `${partial.sessionId}:${partial.messageId}`,
    teamId: partial.teamId ?? 'team-1',
    sessionId: partial.sessionId,
    ownerUserId: partial.ownerUserId ?? 'viewer',
    messageId: partial.messageId,
    messageIndex: partial.messageIndex ?? 0,
    role: partial.role ?? 'user',
    messageText: partial.messageText ?? 'deploy target payload',
    attachmentNames: partial.attachmentNames ?? '',
    attachmentText: partial.attachmentText ?? '',
    attachments: partial.attachments ?? [],
    messageCreatedAt: partial.messageCreatedAt ?? new Date('2026-12-10T00:00:00Z'),
    indexedAt: new Date('2026-12-10T00:00:00Z'),
    indexVersion: 1,
    score: partial.score ?? 1,
  }
}

describe('searchTeamMessages', () => {
  test('enforces strict ACL matrix across teams, bots, private, external, BERGA, and archived', async () => {
    const conversations: ConvRow[] = [
      {
        sessionId: 'own',
        userId: 'viewer',
        teamId: 'team-1',
        generalAccess: 'none',
        title: 'Own Task',
      },
      {
        sessionId: 'shared',
        userId: 'other',
        teamId: 'team-1',
        generalAccess: 'none',
        participantIds: ['viewer'],
        title: 'Shared',
      },
      {
        sessionId: 'team-open',
        userId: 'other',
        teamId: 'team-1',
        generalAccess: 'view',
        title: 'Team Open',
      },
      {
        sessionId: 'channel-open',
        userId: 'other',
        teamId: 'team-1',
        kind: 'channel',
        generalAccess: 'reply',
        title: 'General Chat',
      },
      {
        sessionId: 'other-bot',
        userId: 'other',
        teamId: 'team-1',
        avatar: '01-bot',
        generalAccess: 'view',
        title: 'Private Bot',
      },
      {
        sessionId: 'other-private',
        userId: 'other',
        teamId: 'team-1',
        generalAccess: 'none',
        title: 'Secret Task',
      },
      {
        sessionId: 'other-team',
        userId: 'viewer',
        teamId: 'team-2',
        generalAccess: 'view',
        title: 'Other Team',
      },
      {
        sessionId: 'external-slack',
        userId: 'viewer',
        teamId: 'team-1',
        external: 'slack',
        title: 'Slack Mirror',
      },
      {
        sessionId: 'berga-chat',
        userId: 'viewer',
        teamId: 'team-1',
        metadata: { source: 'agent.berga' },
        title: 'Berga',
      },
      {
        sessionId: 'archived-own',
        userId: 'viewer',
        teamId: 'team-1',
        archivedAt: new Date(),
        title: 'Archived',
      },
      {
        sessionId: 'member-archived',
        userId: 'other',
        teamId: 'team-1',
        generalAccess: 'view',
        memberArchivedAt: { viewer: new Date() },
        title: 'Member Archived',
      },
    ]
    const indexDocs = conversations.map((c) =>
      makeDoc({
        sessionId: c.sessionId,
        messageId: 'm1',
        teamId: c.teamId ?? 'team-1',
        ownerUserId: c.userId,
      }),
    )
    const liveMessages = indexDocs.map((d) => ({ sessionId: d.sessionId, messageId: d.messageId }))
    const res = await searchTeamMessages(
      {
        teamId: 'team-1',
        viewerUserId: 'viewer',
        q: 'deploy',
        match: 'all',
        archived: 'exclude',
        limit: 20,
      },
      makeDeps({ conversations, indexDocs, liveMessages }),
    )

    expect(res.hits.map((h) => h.sessionId).sort((a, b) => a.localeCompare(b))).toEqual([
      'channel-open',
      'own',
      'shared',
      'team-open',
    ])
  })

  test('prevents ACL crowding and supports >2000 readable conversations fallback', async () => {
    const manyConvs: ConvRow[] = Array.from({ length: 2_005 }, (_, i) => ({
      sessionId: `c-${i}`,
      userId: 'viewer',
      teamId: 'team-1',
      title: `Conv ${i}`,
    }))
    const privateDocs = Array.from({ length: 50 }, (_, i) =>
      makeDoc({
        sessionId: `priv-${i}`,
        ownerUserId: 'other',
        messageId: `pm-${i}`,
        messageText: 'deploy secret',
      }),
    )
    const visibleDoc = makeDoc({
      sessionId: 'c-2004',
      messageId: 'm-visible',
      messageText: 'deploy visible',
    })
    const res = await searchTeamMessages(
      {
        teamId: 'team-1',
        viewerUserId: 'viewer',
        q: 'deploy',
        match: 'all',
        archived: 'exclude',
        limit: 10,
      },
      makeDeps({
        conversations: [
          ...manyConvs,
          {
            sessionId: 'priv-0',
            userId: 'other',
            teamId: 'team-1',
            generalAccess: 'none',
            title: 'Hidden',
          },
        ],
        indexDocs: [...privateDocs, visibleDoc],
        liveMessages: [{ sessionId: 'c-2004', messageId: 'm-visible' }],
      }),
    )

    expect(res.hits.map((h) => h.messageId)).toEqual(['m-visible'])
  })

  test('discards ghost hits missing from agent_messages and schedules cleanup', async () => {
    const deleted: { teamId?: string; sessionId: string; messageIds?: string[] }[] = []
    const res = await searchTeamMessages(
      {
        teamId: 'team-1',
        viewerUserId: 'viewer',
        q: 'deploy',
        match: 'all',
        archived: 'exclude',
        limit: 20,
      },
      makeDeps({
        conversations: [{ sessionId: 's1', userId: 'viewer', teamId: 'team-1', title: 'S1' }],
        indexDocs: [
          makeDoc({ sessionId: 's1', messageId: 'live-1' }),
          makeDoc({ sessionId: 's1', messageId: 'ghost-1' }),
        ],
        liveMessages: [{ sessionId: 's1', messageId: 'live-1' }],
        onScheduleDelete: (payload) => deleted.push(payload),
      }),
    )

    expect(res.hits.map((h) => h.messageId)).toEqual(['live-1'])
    expect(deleted).toEqual([{ teamId: 'team-1', sessionId: 's1', messageIds: ['ghost-1'] }])
  })

  test('paginates with RRF without duplicates and classifies attachment hits', async () => {
    const docs = [
      makeDoc({
        sessionId: 's1',
        messageId: 'm1',
        messageText: 'deploy step 1',
        messageCreatedAt: new Date('2026-12-01T00:00:00Z'),
        score: 1.5,
      }),
      makeDoc({
        sessionId: 's1',
        messageId: 'm2',
        messageText: 'unrelated body',
        attachmentNames: 'deploy-plan.pdf',
        attachments: [
          { fileName: 'deploy-plan.pdf', groupId: 'g1', extractedText: 'deploy checklist' },
        ],
        messageCreatedAt: new Date('2026-12-03T00:00:00Z'),
        score: 1.2,
      }),
      makeDoc({
        sessionId: 's1',
        messageId: 'm3',
        messageText: 'deploy step 3',
        messageCreatedAt: new Date('2026-12-02T00:00:00Z'),
        score: 0.9,
      }),
    ]
    const deps = makeDeps({
      conversations: [{ sessionId: 's1', userId: 'viewer', teamId: 'team-1', title: 'S1' }],
      indexDocs: docs,
      liveMessages: docs.map((d) => ({ sessionId: d.sessionId, messageId: d.messageId })),
    })
    const page1 = await searchTeamMessages(
      {
        teamId: 'team-1',
        viewerUserId: 'viewer',
        q: 'deploy',
        match: 'all',
        archived: 'exclude',
        limit: 2,
      },
      deps,
    )

    expect(page1.hasMore).toBe(true)
    expect(page1.nextCursor).toBeTruthy()
    const attHit = page1.hits.find((h) => h.messageId === 'm2')

    if (attHit) {
      expect(attHit.matchSource).toBe('attachment')
      expect(attHit.attachment?.fileName).toBe('deploy-plan.pdf')
    }

    const page2 = await searchTeamMessages(
      {
        teamId: 'team-1',
        viewerUserId: 'viewer',
        q: 'deploy',
        match: 'all',
        archived: 'exclude',
        limit: 2,
        cursor: page1.nextCursor!,
      },
      deps,
    )
    const combinedIds = [...page1.hits, ...page2.hits].map((h) => h.messageId)

    expect(page2.hasMore).toBe(false)
    expect(new Set(combinedIds).size).toBe(3)
  })

  test('past 2000 conversations, a file closed to the person leaves no trace either', async () => {
    const conversations: ConvRow[] = Array.from({ length: 2_005 }, (_, i) => ({
      sessionId: `c-${i}`,
      userId: 'viewer',
      teamId: 'team-1',
    }))
    const closed = makeDoc({
      sessionId: 'c-1',
      messageId: 'closed',
      messageText: 'contratos enviados',
      attachmentNames: 'a.pdf',
      attachments: [
        {
          fileName: 'a.pdf',
          groupId: 'g',
          extractedText: 'segredo',
          extractedAt: new Date(),
          uploadedBy: 'other',
        },
      ],
      messageCreatedAt: new Date('2026-12-01T00:00:00Z'),
      score: 99,
    })
    const open = makeDoc({
      sessionId: 'c-2',
      messageId: 'open',
      messageText: 'contratos abertos',
      messageCreatedAt: new Date('2026-12-02T00:00:00Z'),
    })
    const ask = async (q: string) =>
      (
        await searchTeamMessages(
          {
            teamId: 'team-1',
            viewerUserId: 'viewer',
            q,
            match: 'all',
            archived: 'exclude',
            limit: 10,
          },
          makeDeps({ conversations, indexDocs: [closed, open], liveMessages: [closed, open] }),
        )
      ).hits.map((hit) => hit.messageId)

    expect(await ask('contratos')).toEqual(['open', 'closed'])
    expect(await ask('contratos segredo')).toEqual(['open', 'closed'])
    expect(await ask('contrato segredo')).not.toContain('closed')
  })
})
