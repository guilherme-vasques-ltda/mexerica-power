import { z } from 'zod'

import { escapeRegExp } from '@/lib/agent/db/shared'
import { getTeamMembership } from '@/lib/identity'
import { withoutHiddenSessions } from '@/lib/identity/token-team-scope'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { meetingBots } from '@/lib/meetings/bot-store'
import { meetingTranscripts } from '@/lib/meetings/transcript-store'

import type { ToolResult } from '@/lib/mcp/protocol'
import type { McpCallContext } from '@/routes/mcp/types'

const MAX_LIST_LIMIT = 50
const MAX_TRANSCRIPT_LIMIT = 200
const MAX_TRANSCRIPT_OFFSET = 10_000
const MAX_SPEAKERS = 50

const listInput = z.object({
  team_id: z.string().trim().min(1),
  query: z.string().trim().max(120).optional(),
  cursor: z.string().trim().min(1).max(400).optional(),
  limit: z.number().int().min(1).max(MAX_LIST_LIMIT).default(20),
})

const getInput = z.object({
  team_id: z.string().trim().min(1),
  meeting_id: z.string().trim().min(1).max(200),
})

const transcriptInput = z.object({
  team_id: z.string().trim().min(1),
  meeting_id: z.string().trim().min(1).max(200),
  offset: z.number().int().min(0).max(MAX_TRANSCRIPT_OFFSET).default(0),
  limit: z.number().int().min(1).max(MAX_TRANSCRIPT_LIMIT).default(100),
})

type MeetingCursor = { createdAt: string; id: string }

function encodeCursor(createdAt: Date | string, id: string): string {
  const iso = createdAt instanceof Date ? createdAt.toISOString() : createdAt

  return Buffer.from(JSON.stringify({ createdAt: iso, id }), 'utf8').toString('base64url')
}

function decodeCursor(raw: string): { createdAt: Date; id: string } | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as MeetingCursor

    if (typeof parsed?.createdAt !== 'string' || typeof parsed?.id !== 'string' || !parsed.id) {
      return null
    }
    const createdAt = new Date(parsed.createdAt)

    if (!Number.isFinite(createdAt.getTime())) return null

    return { createdAt, id: parsed.id }
  } catch {
    return null
  }
}

async function requireMember(ctx: McpCallContext, teamId: string): Promise<ToolResult | null> {
  if (!(await getTeamMembership(ctx.userId, teamId))) {
    return toolError(`You are not a member of team ${teamId}.`)
  }

  return null
}

/** Until its conversation is linked, a meeting belongs to the Bot that asked for it. */
function reachableMeetings(): { $nor?: Record<string, unknown>[] } {
  const $nor = [
    ...(withoutHiddenSessions().$nor ?? []),
    ...(withoutHiddenSessions('parentBotSessionId').$nor ?? []).map((asked) => ({
      sessionId: null,
      ...asked,
    })),
  ]

  return $nor.length ? { $nor } : {}
}

/**
 * Lists meetings owned by the caller in one team, newest first (`createdAt`, `_id`).
 * Returns metadata only so callers resolve a meeting_id before asking for transcript pages.
 */
export async function nuphosListMeetings(
  args: Record<string, unknown>,
  ctx: McpCallContext,
): Promise<ToolResult> {
  const parsed = listInput.safeParse(args)

  if (!parsed.success) return toolError(parsed.error.message)
  const { team_id: teamId, query, cursor, limit } = parsed.data
  const denied = await requireMember(ctx, teamId)

  if (denied) return denied

  const decodedCursor = cursor ? decodeCursor(cursor) : null

  if (cursor && !decodedCursor) return toolError('Invalid cursor.')

  const andClauses: Record<string, unknown>[] = [
    { teamId, userId: ctx.userId, ...reachableMeetings() },
  ]

  if (query) {
    const pattern = new RegExp(escapeRegExp(query), 'i')

    andClauses.push({ $or: [{ botName: pattern }, { platform: pattern }] })
  }
  if (decodedCursor) {
    andClauses.push({
      $or: [
        { createdAt: { $lt: decodedCursor.createdAt } },
        { createdAt: decodedCursor.createdAt, _id: { $lt: decodedCursor.id } },
      ],
    })
  }
  const filter = andClauses.length === 1 ? andClauses[0]! : { $and: andClauses }
  const rows = await meetingBots()
    .find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .toArray()
  const page = rows.slice(0, limit)
  const last = page.at(-1)

  return toolResult({
    meetings: page.map((bot) => ({
      meeting_id: bot._id,
      bot_name: bot.botName,
      platform: bot.platform,
      status: bot.status,
      session_id: bot.sessionId,
      created_at:
        bot.createdAt instanceof Date ? bot.createdAt.toISOString() : String(bot.createdAt),
    })),
    next_cursor: rows.length > limit && last ? encodeCursor(last.createdAt, last._id) : null,
    read_only: true,
  })
}

/** Returns summary metadata (speakers, segment count, timestamps) for one meeting. */
export async function nuphosGetMeeting(
  args: Record<string, unknown>,
  ctx: McpCallContext,
): Promise<ToolResult> {
  const parsed = getInput.safeParse(args)

  if (!parsed.success) return toolError(parsed.error.message)
  const { team_id: teamId, meeting_id: meetingId } = parsed.data
  const denied = await requireMember(ctx, teamId)

  if (denied) return denied

  const bot = await meetingBots().findOne({
    _id: meetingId,
    teamId,
    userId: ctx.userId,
    ...reachableMeetings(),
  })

  if (!bot) return toolError(`Meeting not found: ${meetingId}`)
  const transcriptBotId = bot.botId ?? bot._id
  const transcriptFilter = { botId: transcriptBotId, teamId, userId: ctx.userId }
  const col = meetingTranscripts()
  const [segmentCount, rawSpeakers] = await Promise.all([
    col.countDocuments(transcriptFilter),
    col.distinct('speaker', transcriptFilter),
  ])
  const speakers = rawSpeakers
    .filter((speaker): speaker is string => typeof speaker === 'string' && speaker.length > 0)
    .slice(0, MAX_SPEAKERS)

  return toolResult({
    meeting_id: bot._id,
    bot_name: bot.botName,
    platform: bot.platform,
    status: bot.status,
    session_id: bot.sessionId,
    created_at: bot.createdAt instanceof Date ? bot.createdAt.toISOString() : String(bot.createdAt),
    speakers,
    segment_count: segmentCount,
    read_only: true,
  })
}

/** Reads one bounded page of transcript segments with an explicit `next_offset` cursor. */
export async function nuphosGetMeetingTranscript(
  args: Record<string, unknown>,
  ctx: McpCallContext,
): Promise<ToolResult> {
  const parsed = transcriptInput.safeParse(args)

  if (!parsed.success) return toolError(parsed.error.message)
  const { team_id: teamId, meeting_id: meetingId, offset, limit } = parsed.data
  const denied = await requireMember(ctx, teamId)

  if (denied) return denied

  const bot = await meetingBots().findOne({
    _id: meetingId,
    teamId,
    userId: ctx.userId,
    ...reachableMeetings(),
  })

  if (!bot) return toolError(`Meeting not found: ${meetingId}`)
  const transcriptBotId = bot.botId ?? bot._id
  const rows = await meetingTranscripts()
    .find({ botId: transcriptBotId, teamId, userId: ctx.userId })
    .sort({ recallTimestampMs: 1, createdAt: 1 })
    .skip(offset)
    .limit(limit + 1)
    .toArray()
  const page = rows.slice(0, limit)
  const hasMore = rows.length > limit

  return toolResult({
    meeting_id: bot._id,
    bot_name: bot.botName,
    platform: bot.platform,
    offset,
    limit,
    segments: page.map((seg) => ({
      kind: seg.kind,
      speaker: seg.speaker,
      is_bot_speaker: seg.isBotSpeaker,
      text: seg.text,
      timestamp_ms: seg.recallTimestampMs,
    })),
    next_offset:
      hasMore && offset + page.length < MAX_TRANSCRIPT_OFFSET ? offset + page.length : null,
    read_only: true,
  })
}
