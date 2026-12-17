// Mexerica (MEP-902): structured progress checkpoints per agent session.
import { z } from 'zod'

import { agentConversations } from '@/lib/agent/db/shared'
import { toolInputJsonSchema } from '@/lib/claude-code-preview/preview-tools/ai-sdk-adapter'
import { toolError, toolResult } from '@/lib/mcp/protocol'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { Collection } from 'mongodb'

export const SESSION_CHECKPOINT_TOOL = 'update_session_checkpoint'
export const SESSION_CHECKPOINT_STATUSES = ['working', 'waiting', 'blocked', 'done'] as const
export const SESSION_CHECKPOINT_MAX_SUMMARY_LENGTH = 240
export const SESSION_CHECKPOINT_MAX_RAW_SUMMARY_LENGTH = 1000

export type SessionCheckpointStatus = (typeof SESSION_CHECKPOINT_STATUSES)[number]

export type SessionCheckpoint = {
  status: SessionCheckpointStatus
  summary: string
  updatedAt: Date
}

export type SerializedSessionCheckpoint = {
  status: SessionCheckpointStatus
  summary: string
  updatedAt: string
}

export type SessionCheckpointDeps = {
  conversations?: Pick<Collection<AgentConversation>, 'updateOne'>
  now?: () => Date
}

const VALID_STATUSES: ReadonlySet<string> = new Set(SESSION_CHECKPOINT_STATUSES)
const ALLOWED_ORIGINS: ReadonlySet<string> = new Set(['user', 'trigger'])

const checkpointToolInputSchema = z
  .object({
    label: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe('Short step label in the conversation language.'),
    status: z
      .enum(SESSION_CHECKPOINT_STATUSES)
      .describe('Current session progress state: working, waiting, blocked, or done.'),
    summary: z
      .string()
      .min(1)
      .max(SESSION_CHECKPOINT_MAX_RAW_SUMMARY_LENGTH)
      .describe(
        `Concise single-line progress summary (sanitized and truncated to ${String(SESSION_CHECKPOINT_MAX_SUMMARY_LENGTH)} chars).`,
      ),
  })
  .strict()

/**
 * Deterministic single-line sanitization for a checkpoint summary: repairs lone
 * surrogates, converts line breaks and tabs to spaces, strips control, format,
 * bidi-control, variation-selector and default-ignorable code points BEFORE
 * NFC normalization, collapses whitespace, and truncates to 240 Unicode code
 * points without splitting surrogate pairs.
 */
export function sanitizeCheckpointSummary(raw: string): string {
  const cleaned = raw
    .toWellFormed()
    .replace(/[\r\n\t]+/gu, ' ')
    .replace(/[\p{Cc}\p{Cf}\p{Bidi_Control}\p{Default_Ignorable_Code_Point}]+/gu, '')
    .normalize('NFC')
    .replace(/\s+/gu, ' ')
    .trim()

  return Array.from(cleaned).slice(0, SESSION_CHECKPOINT_MAX_SUMMARY_LENGTH).join('').trimEnd()
}

export function isSessionCheckpointStatus(value: unknown): value is SessionCheckpointStatus {
  return typeof value === 'string' && VALID_STATUSES.has(value)
}

/** Normalizes a stored or incoming checkpoint object, returning null if malformed. */
export function normalizeSessionCheckpoint(
  raw: unknown,
  fallbackDate?: Date,
): SessionCheckpoint | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>

  if (!isSessionCheckpointStatus(record.status)) return null
  if (typeof record.summary !== 'string') return null
  const summary = sanitizeCheckpointSummary(record.summary)

  if (!summary) return null

  let updatedAt: Date | undefined

  if (record.updatedAt instanceof Date) {
    updatedAt = record.updatedAt
  } else if (typeof record.updatedAt === 'string') {
    updatedAt = new Date(record.updatedAt)
  } else if (fallbackDate) {
    updatedAt = fallbackDate
  }

  if (!updatedAt || Number.isNaN(updatedAt.getTime())) return null

  return { status: record.status, summary, updatedAt }
}

/** JSON-ready representation for conversation list/detail responses; absent when unset or invalid. */
export function serializeSessionCheckpoint(raw: unknown): SerializedSessionCheckpoint | undefined {
  const normalized = normalizeSessionCheckpoint(raw)

  if (!normalized) return undefined

  return {
    status: normalized.status,
    summary: normalized.summary,
    updatedAt: normalized.updatedAt.toISOString(),
  }
}

type CheckpointScopeResult =
  | {
      ok: true
      sessionId: string
      teamId: string
      ownerUserId: string
      turnKey: string
      turnOrigin: 'user' | 'trigger'
    }
  | { ok: false; error: string }

function resolveCheckpointScope(ctx: PreviewToolContext): CheckpointScopeResult {
  const sessionId = ctx.sessionId.trim()
  const teamId = ctx.teamId.trim()
  const ownerUserId = (ctx.conversationOwnerUserId ?? ctx.userId).trim()
  const turnKey = ctx.callerTurnKey?.trim()
  const turnOrigin = ctx.callerTurnOrigin

  if (!sessionId || !teamId || !ownerUserId) {
    return { ok: false, error: 'Current conversation scope is missing.' }
  }
  if (!turnKey) {
    return {
      ok: false,
      error: 'Session checkpoint updates require a turn-bound active token.',
    }
  }
  if (!turnOrigin || !ALLOWED_ORIGINS.has(turnOrigin)) {
    return {
      ok: false,
      error: 'Session checkpoint updates require an authorized turn-bound origin.',
    }
  }

  return { ok: true, sessionId, teamId, ownerUserId, turnKey, turnOrigin }
}

/** Updates the checkpoint of the current conversation only during an active turn. */
export async function updateSessionCheckpoint(
  ctx: PreviewToolContext,
  rawArgs: unknown,
  deps?: SessionCheckpointDeps,
) {
  const parsed = checkpointToolInputSchema.safeParse(rawArgs)

  if (!parsed.success) {
    return toolError(
      parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
        .join('; '),
    )
  }

  const summary = sanitizeCheckpointSummary(parsed.data.summary)

  if (!summary) return toolError('summary must contain visible text.')

  const scope = resolveCheckpointScope(ctx)

  if (!scope.ok) return toolError(scope.error)

  const now = (deps?.now ?? (() => new Date()))()
  const checkpoint: SessionCheckpoint = {
    status: parsed.data.status,
    summary,
    updatedAt: now,
  }
  const conversations = deps?.conversations ?? agentConversations()
  const result = await conversations.updateOne(
    {
      sessionId: scope.sessionId,
      teamId: scope.teamId,
      userId: scope.ownerUserId,
      'claudeCodePreviewContext.activeTurnKey': scope.turnKey,
      'claudeCodePreviewContext.activeTurnOrigin': scope.turnOrigin,
      archivedAt: { $exists: false },
      kind: { $ne: 'channel' },
    },
    { $set: { checkpoint } },
  )

  if (result.matchedCount === 0) {
    return toolError('Conversation not found or cannot accept a checkpoint.')
  }

  return toolResult({
    sessionId: scope.sessionId,
    checkpoint: serializeSessionCheckpoint(checkpoint),
  })
}

export function sessionCheckpointToolModule(deps?: SessionCheckpointDeps): PreviewToolModule {
  return {
    definitions: [
      {
        name: SESSION_CHECKPOINT_TOOL,
        description:
          'Record a lightweight single-line progress checkpoint on this conversation (status: working, waiting, blocked, or done, plus a concise summary up to 240 chars). Always updates only the current session.',
        inputSchema: toolInputJsonSchema(checkpointToolInputSchema),
      },
    ],
    handlers: (ctx) => ({
      [SESSION_CHECKPOINT_TOOL]: async (args) => await updateSessionCheckpoint(ctx, args, deps),
    }),
  }
}
