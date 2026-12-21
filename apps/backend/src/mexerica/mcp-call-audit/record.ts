import type { ObjectId } from 'mongodb'

export const MCP_CALL_STATUSES = ['ok', 'tool-error', 'failed'] as const
export type McpCallStatus = (typeof MCP_CALL_STATUSES)[number]

export const MCP_CALL_ERROR_CLASSES = [
  'timeout',
  'cancelled',
  'blocked',
  'policy',
  'redirect',
  'unreachable',
  'http-client',
  'http-server',
  'rpc-invalid',
  'rpc-method',
  'rpc-params',
  'rpc-internal',
  'rpc-other',
  'tool-reported',
  'unreadable',
  'internal',
] as const
export type McpCallErrorClass = (typeof MCP_CALL_ERROR_CLASSES)[number]

export const MCP_CALL_SERVER_KINDS = ['external', 'native'] as const
export type McpCallServerKind = (typeof MCP_CALL_SERVER_KINDS)[number]

/** An external server's tool name can carry anything its owner chose, so it is never stored. */
export const EXTERNAL_TOOL = 'external'

/** The names shown for the servers Mexerica itself serves; any other id is a team server. */
export const NATIVE_SERVER_LABELS: Record<string, string> = {
  'native-tools': 'Mexerica tools',
  'native-credentials': 'Mexerica credentials',
}

/** The only fields a stored call can have. */
export type McpCallRecord = {
  teamId: string
  serverKind: McpCallServerKind
  serverId: string
  toolName: string
  sessionId: string
  startedAt: Date
  status: McpCallStatus
  durationMs?: number
  errorClass?: McpCallErrorClass
  argCount?: number
  argBytes?: number
  resultCount?: number
  resultBytes?: number
}

export type McpCallDoc = McpCallRecord & { _id: ObjectId; expiresAt: Date }

const NAME = /^[\p{L}\p{N}_.:-]{1,96}$/u
const IDENT = /^[A-Za-z0-9_-]{1,128}$/u
const MAX_COUNT = 1_000_000
const MAX_BYTES = 64 * 1024 * 1024
const MAX_DURATION_MS = 24 * 60 * 60 * 1000

const has = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value)

function measured(value: unknown, max: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.min(Math.round(value), max)
    : undefined
}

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
  const durationMs = measured(raw.durationMs, MAX_DURATION_MS)
  const argCount = measured(raw.argCount, MAX_COUNT)
  const argBytes = measured(raw.argBytes, MAX_BYTES)
  const resultCount = measured(raw.resultCount, MAX_COUNT)
  const resultBytes = measured(raw.resultBytes, MAX_BYTES)

  if (durationMs !== undefined) record.durationMs = durationMs
  if (raw.status !== 'ok' && has(MCP_CALL_ERROR_CLASSES, raw.errorClass))
    record.errorClass = raw.errorClass
  if (argCount !== undefined) record.argCount = argCount
  if (argBytes !== undefined) record.argBytes = argBytes
  if (resultCount !== undefined) record.resultCount = resultCount
  if (resultBytes !== undefined) record.resultBytes = resultBytes

  return record
}

/** The same allowlist for what the API returns. */
export function mcpCallView(doc: McpCallDoc, serverLabel: string | null = null) {
  const clean = sanitizeMcpCall(doc)

  if (!clean) return null
  const { teamId: _team, ...record } = clean

  return {
    id: doc._id.toHexString(),
    ...record,
    serverLabel,
    startedAt: record.startedAt.toISOString(),
  }
}
export type McpCallView = NonNullable<ReturnType<typeof mcpCallView>>
