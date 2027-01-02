// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { RunHandoff } from '@/lib/lifecycle'
import { logError, logEvent } from '@/lib/observability'
import { askedChanges } from '@/mexerica/file-approval/changes'
import { personWaits } from '@/mexerica/turn-guards/acp-hooks'

import { agentHostAway } from './openab-acp-connect'
import { OpenAbConnectionLostError } from './openab-acp-errors'

import type {
  OpenAbPermissionHandler,
  OpenAbPermissionOption,
  OpenAbPermissionOutcome,
} from './openab-acp-session'
import type { AskedChange } from '../../../../../packages/file-changes/src/title.ts'
import type { TurnWatchdog } from '@/mexerica/turn-guards/turn-watchdog'

export type OpenAbPermissionRequest = {
  sessionId: string
  toolCall: {
    toolCallId: string
    title: string
    name?: string
    kind?: string
    rawInput?: unknown
    /** Mexerica (MEP-1790): where the file really is, links followed, as its own computer says. */
    realPath?: string
    /** Mexerica: the files in the request's own diffs; none when one cannot be shown. */
    diffs?: AskedChange[]
    /** Mexerica: the files it would change, whole, as the card shows them (`withFileChanges`). */
    changes?: AskedChange[]
    /** Mexerica: codex-acp also asks for every later write under this folder. */
    grantRoot?: true
  }
  /** Mexerica: the card's title, where the runtime's own joins a connector to its tool. No rule reads it. */
  cardTitle?: string
  rootTool?: boolean
  /** Mexerica: codex-acp asks about an MCP call it named earlier, by the call's id alone. */
  mcpApproval?: true
  options: OpenAbPermissionOption[]
}

type PermissionTarget = {
  sessionId?: string
  onPermissionRequest?: OpenAbPermissionHandler
  watchdog?: TurnWatchdog
}

const cancelled = (): OpenAbPermissionOutcome => ({ outcome: { outcome: 'cancelled' } })

/** What to call once an answer left for the computer, kept beside the answer itself. */
const whenSent = new WeakMap<OpenAbPermissionOutcome, () => void>()

export function onceSent(answer: OpenAbPermissionOutcome, sent: (() => void) | undefined) {
  if (sent) whenSent.set(answer, sent)

  return answer
}

const realPathOf = (meta: unknown) => {
  const path = (meta as Record<string, unknown> | null | undefined)?.['mexerica/realPath']

  return typeof path === 'string' && path ? { realPath: path } : {}
}

/** What a file request with no input would change, by its own diffs. */
function fileRequest(value: Record<string, unknown>, call: Record<string, unknown>) {
  if (call.kind !== 'edit' || call.rawInput !== undefined) return {}
  const codex = (value._meta as { codex?: { params?: { grantRoot?: unknown } } } | null | undefined)
    ?.codex
  const diffs = askedChanges(call.content)

  return {
    ...(diffs ? { diffs } : {}),
    ...(codex?.params?.grantRoot ? { grantRoot: true as const } : {}),
  }
}

/** codex-acp marks the approval of an MCP call itself; it carries no text the agent wrote. */
function asksMcpCallById(value: Record<string, unknown>, call: Record<string, unknown>) {
  const meta = value._meta as Record<string, unknown> | null | undefined

  return (
    meta?.is_mcp_tool_approval === true &&
    call.kind === 'execute' &&
    call.status === 'pending' &&
    ['title', 'name', 'rawInput', 'content', '_meta'].every((field) => call[field] === undefined)
  )
}

/** CodeBuddy says which tool asks only by its own mark; its page reader is then a `fetch`, as elsewhere. */
const pageReader = (meta: unknown) =>
  (meta as Record<string, unknown> | null | undefined)?.['codebuddy.ai/toolName'] === 'WebFetch'
    ? { kind: 'fetch' }
    : {}

function parsePermissionRequest(params: unknown): OpenAbPermissionRequest | null {
  if (!params || typeof params !== 'object') return null
  const value = params as Record<string, unknown>
  const toolCall = value.toolCall

  if (
    typeof value.sessionId !== 'string' ||
    !toolCall ||
    typeof toolCall !== 'object' ||
    typeof (toolCall as Record<string, unknown>).toolCallId !== 'string' ||
    !Array.isArray(value.options)
  ) {
    return null
  }
  const options = value.options.flatMap((candidate) => {
    if (!candidate || typeof candidate !== 'object') return []
    const option = candidate as Record<string, unknown>

    return typeof option.optionId === 'string' &&
      typeof option.name === 'string' &&
      typeof option.kind === 'string'
      ? [{ optionId: option.optionId, name: option.name, kind: option.kind }]
      : []
  })

  const call = toolCall as Record<string, unknown>
  // Claude stamps a nested permission with _meta.claudeCode.parentToolUseId.
  const rootTool =
    call.kind === 'other' &&
    call.status === 'pending' &&
    call._meta === undefined &&
    options.length === value.options.length

  return {
    sessionId: value.sessionId,
    ...(rootTool ? { rootTool } : {}),
    ...(asksMcpCallById(value, call) && options.length === value.options.length
      ? { mcpApproval: true as const }
      : {}),
    toolCall: {
      toolCallId: call.toolCallId as string,
      title: typeof call.title === 'string' ? call.title : 'OpenAB tool request',
      ...(typeof call.name === 'string' ? { name: call.name } : {}),
      ...(typeof call.kind === 'string' ? { kind: call.kind } : pageReader(call._meta)),
      ...(call.rawInput === undefined ? {} : { rawInput: call.rawInput }),
      ...realPathOf(call._meta),
      ...fileRequest(value, call),
    },
    options,
  }
}

export async function answerPermissionRequest(args: {
  params: unknown
  targets: PermissionTarget[]
  /**
   * Answers a request that belongs to no in-flight prompt. The runtime starts
   * turns on its own (a ScheduleWakeup firing, a background task reporting
   * back), and those tool calls must still reach the authorization layer
   * instead of being cancelled for want of a pending `session/prompt`.
   */
  sessionFallback?: (sessionId: string) => OpenAbPermissionHandler | undefined
  send: (result: OpenAbPermissionOutcome) => void
}): Promise<void> {
  const request = parsePermissionRequest(args.params)
  const pendingHandler = request
    ? args.targets.find(
        (target) => target.sessionId === request.sessionId && target.onPermissionRequest,
      )?.onPermissionRequest
    : undefined
  const handler =
    request && !pendingHandler ? args.sessionFallback?.(request.sessionId) : pendingHandler
  let result = cancelled()

  // Every fail-closed branch here silently cancels the agent's tool call,
  // which the runtime then reports as a completed empty turn — the user sees
  // "(no response)". Name the branch so a cancel is always attributable.
  if (!request) {
    const shape =
      args.params && typeof args.params === 'object'
        ? Object.fromEntries(
            Object.entries(args.params as Record<string, unknown>).map(([k, v]) => [
              k,
              Array.isArray(v) ? `array[${String(v.length)}]` : typeof v,
            ]),
          )
        : { params: typeof args.params }

    logEvent('warn', 'agent.openab_permission.cancelled', { reason: 'parse_failed', ...shape })
  } else if (!handler) {
    logEvent('warn', 'agent.openab_permission.cancelled', {
      reason: 'no_handler_for_session',
      openab_session_id: request.sessionId,
      tool_call_id: request.toolCall.toolCallId,
      target_session_ids: args.targets.map((t) => t.sessionId ?? 'none').join(','),
      session_fallback_registered: Boolean(args.sessionFallback),
    })
  } else {
    const release = personWaits(args.targets, request.sessionId)

    try {
      result = await handler(request)
    } catch (err) {
      // Permission handling is an authorization boundary; still fail closed.
      const fields = {
        openab_session_id: request.sessionId,
        tool_call_id: request.toolCall.toolCallId,
      }

      // Closing this transport makes the runtime ask the server that adopts the turn.
      if (err instanceof RunHandoff) {
        logEvent('info', 'agent.openab_permission.handed_off', fields)

        return
      }

      // A host that is away or hung up, as while it restarts, is expected: a warning (#3425).
      if (agentHostAway(err) || err instanceof OpenAbConnectionLostError)
        logEvent('warn', 'agent.openab_permission.host_away', fields)
      else logError('agent.openab_permission.handler_failed', err, fields)
    } finally {
      release()
    }
  }
  try {
    args.send(result)
    whenSent.get(result)?.()
  } catch {
    // A disconnected transport cannot receive the decision; OpenAB also
    // fails the inner request closed when its relay handle disappears.
  }
}
