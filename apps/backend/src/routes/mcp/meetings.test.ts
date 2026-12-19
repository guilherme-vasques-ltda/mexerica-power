import { beforeEach, describe, expect, test } from 'bun:test'

import { TOOL_DEFINITIONS } from '@/lib/mcp/protocol'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import { agentTools, botTools } from './bot-scope'

import type { db as dbFn } from '@/lib/db'
import type { ToolResult } from '@/lib/mcp/protocol'

type BotDoc = {
  _id: string
  botId?: string
  teamId: string
  userId: string
  botName: string
  platform: string
  status: string
  sessionId?: string
  createdAt: Date
}

type SegmentDoc = {
  _id: string
  botId: string
  teamId: string
  userId: string
  kind: 'speech' | 'chat'
  speaker: string
  isBotSpeaker: boolean
  text: string
  recallTimestampMs: number
  createdAt: Date
}

let member = true
let bots: BotDoc[] = []
let segments: SegmentDoc[] = []
let lastSegmentBotId: string | undefined

function matches(doc: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  if ('$and' in filter && Array.isArray(filter.$and)) {
    return filter.$and.every((part) => matches(doc, part as Record<string, unknown>))
  }
  if ('$or' in filter && Array.isArray(filter.$or)) {
    return filter.$or.some((part) => matches(doc, part as Record<string, unknown>))
  }
  for (const [key, expected] of Object.entries(filter)) {
    const actual = doc[key]

    if (expected instanceof RegExp) {
      if (typeof actual !== 'string' || !expected.test(actual)) return false
      continue
    }
    if (expected && typeof expected === 'object' && '$lt' in expected) {
      const bound = (expected as { $lt: unknown }).$lt

      if (actual instanceof Date && bound instanceof Date) {
        if (actual.getTime() >= bound.getTime()) return false
      } else if (String(actual) >= String(bound)) {
        return false
      }
      continue
    }
    if (actual instanceof Date && expected instanceof Date) {
      if (actual.getTime() !== expected.getTime()) return false
      continue
    }
    if (actual !== expected) return false
  }

  return true
}

function makeCursor<T extends Record<string, unknown>>(rows: T[]) {
  let result = [...rows]

  return {
    sort(spec: Record<string, number>) {
      const entries = Object.entries(spec)

      result.sort((a, b) => {
        for (const [key, dir] of entries) {
          const av = a[key]
          const bv = b[key]
          const cmp =
            av instanceof Date && bv instanceof Date
              ? av.getTime() - bv.getTime()
              : typeof av === 'number' && typeof bv === 'number'
                ? av - bv
                : String(av).localeCompare(String(bv))

          if (cmp !== 0) return cmp * dir
        }

        return 0
      })

      return this
    },
    skip(count: number) {
      result = result.slice(count)

      return this
    },
    limit(count: number) {
      result = result.slice(0, count)

      return this
    },
    async toArray() {
      return result
    },
  }
}

const botCollection = {
  find: (filter: Record<string, unknown>) => makeCursor(bots.filter((b) => matches(b, filter))),
  findOne: async (filter: Record<string, unknown>) => bots.find((b) => matches(b, filter)) ?? null,
}

const transcriptCollection = {
  find: (filter: Record<string, unknown>) => {
    lastSegmentBotId = typeof filter.botId === 'string' ? filter.botId : undefined

    return makeCursor(segments.filter((s) => matches(s, filter)))
  },
  countDocuments: async (filter: Record<string, unknown>) => {
    lastSegmentBotId = typeof filter.botId === 'string' ? filter.botId : undefined

    return segments.filter((s) => matches(s, filter)).length
  },
  distinct: async (field: keyof SegmentDoc, filter: Record<string, unknown>) => [
    ...new Set(segments.filter((s) => matches(s, filter)).map((s) => s[field])),
  ],
}

useDb({
  db: (() => ({
    collection: (name: string) => {
      if (name === 'mexerica_meeting_bots') return botCollection
      if (name === 'mexerica_meeting_transcripts') return transcriptCollection
      throw new Error(`unexpected collection: ${name}`)
    },
  })) as unknown as typeof dbFn,
})

useIdentity({ getTeamMembership: async () => (member ? { role: 'MEMBER' } : null) })

beforeEach(() => {
  member = true
  lastSegmentBotId = undefined
  bots = [
    {
      _id: 'uuid-z-oldest',
      botId: 'recall-old',
      teamId: 't1',
      userId: 'u1',
      botName: 'Mexerica Note',
      platform: 'google_meet',
      status: 'ended',
      createdAt: new Date('2026-12-01T10:00:00Z'),
    },
    {
      _id: 'uuid-a-newest',
      botId: 'recall-new',
      teamId: 't1',
      userId: 'u1',
      botName: 'Alpha Helper',
      platform: 'zoom',
      status: 'ended',
      createdAt: new Date('2026-12-10T10:00:00Z'),
    },
    {
      _id: 'uuid-other-user',
      botId: 'recall-other',
      teamId: 't1',
      userId: 'u2',
      botName: 'Bob Bot',
      platform: 'google_meet',
      status: 'ended',
      createdAt: new Date('2026-12-15T10:00:00Z'),
    },
  ]
  segments = [
    {
      _id: 's1',
      botId: 'recall-new',
      teamId: 't1',
      userId: 'u1',
      kind: 'speech',
      speaker: 'Ana',
      isBotSpeaker: false,
      text: 'Hello team',
      recallTimestampMs: 1000,
      createdAt: new Date('2026-12-10T10:00:01Z'),
    },
    {
      _id: 's2',
      botId: 'recall-new',
      teamId: 't1',
      userId: 'u1',
      kind: 'speech',
      speaker: 'Lucas',
      isBotSpeaker: false,
      text: 'Ready to start',
      recallTimestampMs: 2000,
      createdAt: new Date('2026-12-10T10:00:02Z'),
    },
  ]
})

function parsePayload(res: ToolResult) {
  const first = res.content[0]

  if (!first || first.type !== 'text') {
    throw new Error('Expected text tool result')
  }

  return JSON.parse(first.text) as Record<string, unknown>
}

describe('read-only meeting MCP tools', () => {
  test('advertises list, get, and paginated transcript tools with bounded limits', () => {
    const names = TOOL_DEFINITIONS.map((tool) => tool.name)

    expect(names).toContain('nuphos_list_meetings')
    expect(names).toContain('nuphos_get_meeting')
    expect(names).toContain('nuphos_get_meeting_transcript')

    const listDef = TOOL_DEFINITIONS.find((tool) => tool.name === 'nuphos_list_meetings')
    const transcriptDef = TOOL_DEFINITIONS.find(
      (tool) => tool.name === 'nuphos_get_meeting_transcript',
    )

    expect((listDef?.inputSchema.properties.limit as { maximum?: number }).maximum).toBe(50)
    expect((transcriptDef?.inputSchema.properties.limit as { maximum?: number }).maximum).toBe(200)
    expect((transcriptDef?.inputSchema.properties.offset as { maximum?: number }).maximum).toBe(
      10000,
    )
  })

  test('refuses callers outside the team', async () => {
    member = false
    const { nuphosListMeetings, nuphosGetMeeting, nuphosGetMeetingTranscript } =
      await import('./meetings')
    const ctx = { userId: 'u1' }

    expect((await nuphosListMeetings({ team_id: 't1' }, ctx)).isError).toBe(true)
    expect(
      (await nuphosGetMeeting({ team_id: 't1', meeting_id: 'uuid-a-newest' }, ctx)).isError,
    ).toBe(true)
    expect(
      (await nuphosGetMeetingTranscript({ team_id: 't1', meeting_id: 'uuid-a-newest' }, ctx))
        .isError,
    ).toBe(true)
  })

  test('lists newest first by createdAt with compound cursor and isolates userId', async () => {
    const { nuphosListMeetings } = await import('./meetings')
    const ctx = { userId: 'u1' }

    const first = await nuphosListMeetings({ team_id: 't1', limit: 1 }, ctx)
    const firstBody = parsePayload(first)
    const firstMeetings = firstBody.meetings as { meeting_id: string; bot_name: string }[]

    expect(firstMeetings.map((m) => m.meeting_id)).toEqual(['uuid-a-newest'])
    expect(firstBody.next_cursor).toBeTruthy()

    const second = await nuphosListMeetings(
      { team_id: 't1', limit: 5, cursor: firstBody.next_cursor },
      ctx,
    )
    const secondBody = parsePayload(second)
    const secondMeetings = secondBody.meetings as { meeting_id: string }[]

    expect(secondMeetings.map((m) => m.meeting_id)).toEqual(['uuid-z-oldest'])
    expect(secondBody.next_cursor).toBeNull()
  })

  test('hides another member meeting and resolves transcript segments via bot.botId', async () => {
    const { nuphosGetMeeting, nuphosGetMeetingTranscript } = await import('./meetings')
    const ctx = { userId: 'u1' }

    expect(
      (await nuphosGetMeeting({ team_id: 't1', meeting_id: 'uuid-other-user' }, ctx)).isError,
    ).toBe(true)

    const meta = parsePayload(
      await nuphosGetMeeting({ team_id: 't1', meeting_id: 'uuid-a-newest' }, ctx),
    )

    expect(lastSegmentBotId).toBe('recall-new')
    expect(meta.segment_count).toBe(2)
    expect(meta.speakers).toEqual(['Ana', 'Lucas'])

    const tx = parsePayload(
      await nuphosGetMeetingTranscript(
        { team_id: 't1', meeting_id: 'uuid-a-newest', offset: 0, limit: 1 },
        ctx,
      ),
    )

    expect((tx.segments as { speaker: string }[]).map((s) => s.speaker)).toEqual(['Ana'])
    expect(tx.next_offset).toBe(1)
  })

  test('blocks meeting tools on both bot tokens and task/agent tokens', () => {
    const stub = async () => ({ content: [{ type: 'text' as const, text: 'ok' }] })
    const all = {
      nuphos_ask: stub,
      nuphos_update_session: stub,
      nuphos_list_meetings: stub,
      nuphos_get_meeting: stub,
      nuphos_get_meeting_transcript: stub,
    }

    const botScoped = botTools(all, 'bot-1')

    expect(botScoped.nuphos_list_meetings).toBeUndefined()
    expect(botScoped.nuphos_get_meeting).toBeUndefined()
    expect(botScoped.nuphos_get_meeting_transcript).toBeUndefined()

    const agentScoped = agentTools(all)

    return Promise.all([
      expect(agentScoped.nuphos_list_meetings!({})).resolves.toMatchObject({ isError: true }),
      expect(agentScoped.nuphos_get_meeting!({})).resolves.toMatchObject({ isError: true }),
      expect(agentScoped.nuphos_get_meeting_transcript!({})).resolves.toMatchObject({
        isError: true,
      }),
    ])
  })
})
