import type { ObjectId } from 'mongodb'

export const MCP_CALL_STATUSES = ['ok', 'tool-error', 'failed'] as const
export type McpCallStatus = (typeof MCP_CALL_STATUSES)[number]

export const MCP_CALL_ERROR_CLASSES = ['timeout', 'tool-reported', 'internal'] as const
export type McpCallErrorClass = (typeof MCP_CALL_ERROR_CLASSES)[number]

export const MCP_CALL_SERVER_KINDS = ['native'] as const
export type McpCallServerKind = (typeof MCP_CALL_SERVER_KINDS)[number]

/** The only fields a stored call can have. */
export type McpCallRecord = {
  teamId: string
  serverKind: McpCallServerKind
  serverId: string
  toolName: string
  sessionId: string
  startedAt: Date
  status: McpCallStatus
  errorClass?: McpCallErrorClass
}

export type McpCallDoc = McpCallRecord & { _id: ObjectId; expiresAt: Date }

const NAME = /^[\p{L}\p{N}_.:-]{1,96}$/u
const IDENT = /^[A-Za-z0-9_-]{1,128}$/u

const has = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value)

function pattern(value: unknown, re: RegExp): string | undefined {
  return typeof value === 'string' && re.test(value) ? value : undefined
}

/**
 * Keeps only the allowlisted fields, each checked against its own shape, and nothing else:
 * no argument names or values, no content, no error text. Returns null when a required field
 * is missing or malformed, so a bad record is dropped instead of stored in part.
 */
export function sanitizeMcpCall(input: unknown): McpCallRecord | null {
  if (!input || typeof input !== 'object') return null
  const raw = input as Record<string, unknown>
  const teamId = pattern(raw.teamId, IDENT)
  const serverId = pattern(raw.serverId, IDENT)
  const toolName = pattern(raw.toolName, NAME)
  const sessionId = pattern(raw.sessionId, IDENT)
  const startedAt = raw.startedAt instanceof Date ? raw.startedAt : undefined

  if (
    !teamId ||
    !serverId ||
    !toolName ||
    !sessionId ||
    !startedAt ||
    Number.isNaN(startedAt.getTime()) ||
    !has(MCP_CALL_SERVER_KINDS, raw.serverKind) ||
    !has(MCP_CALL_STATUSES, raw.status)
  )
    return null
  const record: McpCallRecord = {
    teamId,
    serverKind: raw.serverKind,
    serverId,
    toolName,
    sessionId,
    startedAt,
    status: raw.status,
  }

  if (raw.status !== 'ok' && has(MCP_CALL_ERROR_CLASSES, raw.errorClass))
    record.errorClass = raw.errorClass

  return record
}

/** The same allowlist for what the API returns. */
export function mcpCallView(doc: McpCallDoc) {
  const clean = sanitizeMcpCall(doc)

  if (!clean) return null
  const { teamId: _team, ...record } = clean

  return {
    id: doc._id.toHexString(),
    ...record,
    startedAt: record.startedAt.toISOString(),
  }
}
export type McpCallView = NonNullable<ReturnType<typeof mcpCallView>>
