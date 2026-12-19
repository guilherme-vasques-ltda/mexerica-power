// Mexerica (MEP-1207): validation for scheduled gate definitions.
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { isAgentCaller } from '@/mexerica/trigger-guard'

import {
  hasControlChars,
  isCommandInAllowlist,
  isForbiddenShellCommand,
  isPrivateOrLocalHostname,
} from './guards'
import {
  MAX_GATE_ARG_LENGTH,
  MAX_GATE_ARGS,
  MAX_GATE_COMMAND_LENGTH,
  MAX_GATE_EXPECT_BODY_LENGTH,
  MAX_GATE_HEADER_COUNT,
  MAX_GATE_HEADER_NAME_LENGTH,
  MAX_GATE_HEADER_VALUE_LENGTH,
  MAX_GATE_TIMEOUT_MS,
  MAX_GATE_URL_LENGTH,
  MIN_GATE_TIMEOUT_MS,
} from './types'

import type { ExecGate, GateActor, HttpGate, HttpGateMethod, ScheduledGate } from './types'

export {
  clampGateTimeoutMs,
  FORBIDDEN_SHELL_BINARIES,
  isForbiddenShellCommand,
  isPrivateOrLocalHostname,
} from './guards'

const FORBIDDEN_HEADER_NAMES = new Set(['host', 'content-length', 'transfer-encoding'])
const HEADER_NAME_RE = /^[A-Za-z0-9-]+$/

function parseTimeout(raw: unknown): number | undefined {
  if (raw === undefined) return undefined
  if (
    typeof raw !== 'number' ||
    !Number.isInteger(raw) ||
    raw < MIN_GATE_TIMEOUT_MS ||
    raw > MAX_GATE_TIMEOUT_MS
  ) {
    throw new AppError(
      400,
      'invalid_scheduled_gate',
      `scheduledGate.timeoutMs must be an integer between ${String(MIN_GATE_TIMEOUT_MS)} and ${String(MAX_GATE_TIMEOUT_MS)}`,
    )
  }

  return raw
}

function parseExecGate(
  raw: Record<string, unknown>,
  actor: GateActor,
  ownerUserId: string,
  options: ParseGateOptions,
): ExecGate {
  const actorUserId = typeof actor === 'string' ? actor : actor.userId

  if (isAgentCaller(actor) || actorUserId !== ownerUserId || raw.ownerConsent !== true) {
    throw new AppError(
      403,
      'gate_owner_consent_required',
      'Only the human owner can configure an exec gate with explicit ownerConsent: true',
    )
  }
  const { command } = raw

  if (
    typeof command !== 'string' ||
    command.trim().length === 0 ||
    command.length > MAX_GATE_COMMAND_LENGTH ||
    hasControlChars(command)
  ) {
    throw new AppError(
      400,
      'invalid_scheduled_gate',
      'scheduledGate.command must be a non-empty executable path without NUL or newline characters',
    )
  }
  if (isForbiddenShellCommand(command)) {
    throw new AppError(
      400,
      'invalid_scheduled_gate',
      'Shell binaries are forbidden for scheduled exec gates',
    )
  }
  const allowlist =
    options.execCommandAllowlist ?? config.mexericaScheduledGate.execCommandAllowlist

  if (!isCommandInAllowlist(command, allowlist)) {
    throw new AppError(
      403,
      'gate_command_not_allowed',
      'scheduledGate.command is not in the operator allowlist (MEXERICA_SCHEDULED_EXEC_GATE_ALLOWLIST)',
    )
  }

  let args: string[] | undefined

  if (raw.args !== undefined) {
    if (!Array.isArray(raw.args) || raw.args.length > MAX_GATE_ARGS) {
      throw new AppError(
        400,
        'invalid_scheduled_gate',
        `scheduledGate.args must be an array of at most ${String(MAX_GATE_ARGS)} strings`,
      )
    }
    args = raw.args.map((arg) => {
      if (typeof arg !== 'string' || arg.length > MAX_GATE_ARG_LENGTH || arg.includes('\0')) {
        throw new AppError(
          400,
          'invalid_scheduled_gate',
          'Each scheduledGate argument must be a string without NUL bytes',
        )
      }

      return arg
    })
  }

  let cwd: string | undefined

  if (raw.cwd !== undefined) {
    if (
      typeof raw.cwd !== 'string' ||
      raw.cwd.trim().length === 0 ||
      raw.cwd.length > MAX_GATE_COMMAND_LENGTH ||
      hasControlChars(raw.cwd)
    ) {
      throw new AppError(
        400,
        'invalid_scheduled_gate',
        'scheduledGate.cwd must be a valid path without NUL or newline characters',
      )
    }
    cwd = raw.cwd
  }

  return {
    kind: 'exec',
    command,
    ...(args ? { args } : {}),
    ...(cwd ? { cwd } : {}),
    ...(raw.timeoutMs !== undefined ? { timeoutMs: parseTimeout(raw.timeoutMs) } : {}),
    ownerConsent: { approvedBy: ownerUserId, approvedAt: new Date() },
  }
}

export type ParseGateOptions = {
  allowPrivateHttpHosts?: boolean
  allowInsecureHttp?: boolean
  execCommandAllowlist?: readonly string[]
}

function parseHttpHeaders(raw: unknown): Record<string, string> | undefined {
  if (raw === undefined) return undefined
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new AppError(400, 'invalid_scheduled_gate', 'scheduledGate.headers must be an object')
  }
  const entries = Object.entries(raw as Record<string, unknown>)

  if (entries.length > MAX_GATE_HEADER_COUNT) {
    throw new AppError(
      400,
      'invalid_scheduled_gate',
      `scheduledGate.headers allows at most ${String(MAX_GATE_HEADER_COUNT)} entries`,
    )
  }
  const out: Record<string, string> = {}

  for (const [key, value] of entries) {
    if (
      key.length === 0 ||
      key.length > MAX_GATE_HEADER_NAME_LENGTH ||
      !HEADER_NAME_RE.test(key) ||
      FORBIDDEN_HEADER_NAMES.has(key.toLowerCase()) ||
      typeof value !== 'string' ||
      value.length > MAX_GATE_HEADER_VALUE_LENGTH ||
      hasControlChars(value)
    ) {
      throw new AppError(400, 'invalid_scheduled_gate', 'Invalid header in scheduledGate.headers')
    }
    out[key] = value
  }

  return out
}

function parseHttpGate(raw: Record<string, unknown>, options: ParseGateOptions): HttpGate {
  const { url: rawUrl } = raw

  if (
    typeof rawUrl !== 'string' ||
    rawUrl.length === 0 ||
    rawUrl.length > MAX_GATE_URL_LENGTH ||
    hasControlChars(rawUrl)
  ) {
    throw new AppError(400, 'invalid_scheduled_gate', 'scheduledGate.url must be a valid HTTPS URL')
  }
  let parsed: URL

  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new AppError(400, 'invalid_scheduled_gate', 'scheduledGate.url must be a valid URL')
  }
  const protocolAllowed =
    parsed.protocol === 'https:' || (options.allowInsecureHttp && parsed.protocol === 'http:')

  if (!protocolAllowed) {
    throw new AppError(400, 'invalid_scheduled_gate', 'scheduledGate.url must use https://')
  }
  if (parsed.username || parsed.password) {
    throw new AppError(
      400,
      'invalid_scheduled_gate',
      'scheduledGate.url must not contain embedded credentials',
    )
  }
  if (!options.allowPrivateHttpHosts && isPrivateOrLocalHostname(parsed.hostname)) {
    throw new AppError(
      400,
      'invalid_scheduled_gate',
      'scheduledGate.url must not target private, loopback, or link-local hosts',
    )
  }
  const method = (raw.method ?? 'GET') as HttpGateMethod

  if (method !== 'GET' && method !== 'HEAD') {
    throw new AppError(400, 'invalid_scheduled_gate', 'scheduledGate.method must be GET or HEAD')
  }
  const expectStatus = raw.expectStatus ?? 200

  if (
    typeof expectStatus !== 'number' ||
    !Number.isInteger(expectStatus) ||
    expectStatus < 100 ||
    expectStatus > 599
  ) {
    throw new AppError(
      400,
      'invalid_scheduled_gate',
      'scheduledGate.expectStatus must be an HTTP status integer (100-599)',
    )
  }
  let expectBodyContains: string | undefined

  if (raw.expectBodyContains !== undefined) {
    if (
      method === 'HEAD' ||
      typeof raw.expectBodyContains !== 'string' ||
      raw.expectBodyContains.length === 0 ||
      raw.expectBodyContains.length > MAX_GATE_EXPECT_BODY_LENGTH ||
      raw.expectBodyContains.includes('\0')
    ) {
      throw new AppError(
        400,
        'invalid_scheduled_gate',
        'scheduledGate.expectBodyContains requires GET and a non-empty string',
      )
    }
    expectBodyContains = raw.expectBodyContains
  }
  const headers = parseHttpHeaders(raw.headers)

  return {
    kind: 'http',
    url: parsed.toString(),
    method,
    ...(headers && Object.keys(headers).length > 0 ? { headers } : {}),
    ...(raw.timeoutMs !== undefined ? { timeoutMs: parseTimeout(raw.timeoutMs) } : {}),
    expectStatus,
    ...(expectBodyContains ? { expectBodyContains } : {}),
  }
}

export function parseScheduledGate(
  raw: unknown,
  actor: GateActor,
  ownerUserId: string,
  options: ParseGateOptions = {},
): ScheduledGate {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new AppError(400, 'invalid_scheduled_gate', 'scheduledGate must be an object')
  }
  const record = raw as Record<string, unknown>

  if (record.kind === 'exec') return parseExecGate(record, actor, ownerUserId, options)
  if (record.kind === 'http') return parseHttpGate(record, options)
  throw new AppError(400, 'invalid_scheduled_gate', 'scheduledGate.kind must be "exec" or "http"')
}
