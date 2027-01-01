// OpenCode and Codex ask about a call by an id the model's provider chose, and some providers
// number the calls of each reply from zero. A call is told from an earlier one under its id by the
// notice that starts it, once that one ended. Two calls at once under an id cannot be told apart.
import { UNRESOLVED_DISPATCH } from './permission-name'

import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'

type ToolUpdate = Extract<PreviewAgentUpdate, { kind: 'tool' }>
type Asked = { request: OpenAbPermissionRequest; knownTool?: KnownTool }

const hasFields = (input: unknown) =>
  typeof input === 'object' && input !== null && Object.keys(input).length > 0

const onlyFolder = (input: unknown) =>
  !hasFields(input) || Object.keys(input as object).every((field) => field === 'cwd')

/**
 * One turn's calls: a request that cannot be told which call it is about is an unknown tool.
 * `known` is what the turn keeps of each call by its id; a new call inherits nothing from it.
 */
export function callsById(provider: string | undefined, known: Map<string, KnownTool>) {
  const calls = new Map<string, string>()
  const open = new Set<string>()
  const ended = new Set<string>()
  const askedEmpty = new Set<string>()
  const repeated = new Set<string>()
  const byId = provider === 'opencode' || provider === 'codex'

  return {
    tool: ({ toolCallId, acpCall, mcpToolId, rawInput, status }: ToolUpdate) => {
      // Only the runtime's own updates carry `acpCall`; the ones the server adds do not.
      if (!byId || !acpCall) return
      if (status === 'completed' || status === 'failed') {
        open.delete(toolCallId)
        ended.add(toolCallId)

        return
      }
      // OpenCode announces a new call before its input is known, a shell call with its folder
      // alone. One announced with its input was already running beside the call that ended.
      const announced = acpCall.started && (provider === 'codex' || onlyFolder(rawInput))

      if (acpCall.started && open.has(toolCallId)) repeated.add(toolCallId)
      else if (announced && ended.delete(toolCallId)) {
        calls.delete(toolCallId)
        askedEmpty.delete(toolCallId)
        known.delete(toolCallId)
      }
      if (acpCall.started) open.add(toolCallId)
      if (!hasFields(rawInput) || (provider === 'opencode' && acpCall.started)) return
      const call = JSON.stringify([mcpToolId ?? acpCall.callKind, rawInput])

      if ((calls.get(toolCallId) ?? call) !== call) repeated.add(toolCallId)
      calls.set(toolCallId, call)
    },
    asked: ({ request, knownTool }: Asked): Asked => {
      if (!byId) return { request, knownTool }
      const { toolCallId, rawInput } = request.toolCall
      // The request can arrive before the notice of its call: what is known is the ended one's.
      const early = ended.has(toolCallId)

      // Asked about empty, a call can have its input taken for that of the next request.
      if (askedEmpty.has(toolCallId)) repeated.add(toolCallId)
      if (rawInput !== undefined && !hasFields(rawInput)) askedEmpty.add(toolCallId)
      if (!repeated.has(toolCallId) && !(early && !hasFields(rawInput)))
        return { request, knownTool: early ? undefined : knownTool }

      return {
        request: { ...request, toolCall: { ...request.toolCall, rawInput: {} } },
        knownTool: { mcpToolName: UNRESOLVED_DISPATCH },
      }
    },
  }
}
