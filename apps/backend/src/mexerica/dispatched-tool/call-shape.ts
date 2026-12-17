// Codex wraps a dispatcher call once more, and OpenCode names a `nuphos-tools` call
// `nuphos-tools_<tool>`. Both are read as the `mcp__nuphos-tools__<tool>` form the
// dispatcher's calls already take, so the tool they run is the one every reader sees.
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'

const SERVER = 'nuphos-tools'
const CODEX_DISPATCH_TITLE = `mcp.${SERVER}.${DISPATCH_TOOL}`
const OPENCODE_TOOL = new RegExp(`^${SERVER}_([A-Za-z0-9_-]+)$`, 'u')
const DISPATCHER_TITLES = new Set([
  CODEX_DISPATCH_TITLE,
  `${SERVER}_${DISPATCH_TOOL}`,
  `mcp__${SERVER}__${DISPATCH_TOOL}`,
  `Run mcp_${SERVER}_${DISPATCH_TOOL}`,
])
const DISPATCHED_CALLS_KEPT = 4096
// Codex asks about a call by its id alone, so the ids its updates named the dispatcher for.
const dispatchedCalls = new Set<string>()

function fieldsOf(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function shellCard(payload: Record<string, unknown>) {
  const claudeCode = fieldsOf(fieldsOf(payload._meta)?.claudeCode)

  return payload.kind === 'execute' || typeof claudeCode?.toolName === 'string'
}

function asCodexDispatch(payload: Record<string, unknown>): Record<string, unknown> | undefined {
  const { title } = payload
  const input = fieldsOf(payload.rawInput)

  if (input?.server !== SERVER || input.tool !== DISPATCH_TOOL || !('arguments' in input))
    return undefined
  if (title === CODEX_DISPATCH_TITLE)
    return {
      ...payload,
      title: `mcp__${SERVER}__${DISPATCH_TOOL}`,
      rawInput: input.arguments ?? {},
    }
  if (title !== undefined) return undefined
  const call = fieldsOf(input.arguments)

  return {
    ...payload,
    rawInput: call && 'arguments' in call ? (call.arguments ?? {}) : (input.arguments ?? {}),
  }
}

function namesDispatcher(payload: { title?: unknown; rawInput?: unknown }) {
  const input = fieldsOf(payload.rawInput)

  return (
    (typeof payload.title === 'string' && DISPATCHER_TITLES.has(payload.title)) ||
    (input?.server === SERVER && input.tool === DISPATCH_TOOL)
  )
}

function rememberDispatched(toolCallId: string) {
  dispatchedCalls.delete(toolCallId)
  dispatchedCalls.add(toolCallId)
  for (const id of dispatchedCalls) {
    if (dispatchedCalls.size <= DISPATCHED_CALLS_KEPT) break
    dispatchedCalls.delete(id)
  }
}

/** Whether the call runs through the dispatcher, as it or any of its updates said. */
export function viaDispatcher(toolCall: {
  toolCallId: string
  title?: unknown
  rawInput?: unknown
}) {
  return namesDispatcher(toolCall) || dispatchedCalls.has(toolCall.toolCallId)
}

/** The update with a Codex or OpenCode `nuphos-tools` call in the dispatcher's own form. */
export function asNuphosToolCall(
  payload: Record<string, unknown>,
  toolCallId?: string,
): Record<string, unknown> {
  if (toolCallId && namesDispatcher(payload)) rememberDispatched(toolCallId)
  const codex = asCodexDispatch(payload)

  if (codex) return codex
  const { title } = payload
  const tool =
    typeof title === 'string' && !shellCard(payload) ? OPENCODE_TOOL.exec(title)?.[1] : undefined

  return tool ? { ...payload, title: `mcp__${SERVER}__${tool}` } : payload
}
