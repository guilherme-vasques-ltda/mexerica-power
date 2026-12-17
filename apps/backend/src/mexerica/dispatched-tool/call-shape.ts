// Codex wraps a dispatcher call once more, and OpenCode names a `nuphos-tools` call
// `nuphos-tools_<tool>`. Both are read as the `mcp__nuphos-tools__<tool>` form the
// dispatcher's calls already take, so the tool they run is the one every reader sees.
import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'

const SERVER = 'nuphos-tools'
const CODEX_DISPATCH_TITLE = `mcp.${SERVER}.${DISPATCH_TOOL}`
const OPENCODE_TOOL = new RegExp(`^${SERVER}_([A-Za-z0-9_-]+)$`, 'u')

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

/** The update with a Codex or OpenCode `nuphos-tools` call in the dispatcher's own form. */
export function asNuphosToolCall(payload: Record<string, unknown>): Record<string, unknown> {
  const codex = asCodexDispatch(payload)

  if (codex) return codex
  const { title } = payload
  const tool =
    typeof title === 'string' && !shellCard(payload) ? OPENCODE_TOOL.exec(title)?.[1] : undefined

  return tool ? { ...payload, title: `mcp__${SERVER}__${tool}` } : payload
}
