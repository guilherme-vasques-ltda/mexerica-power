// OpenCode asks about a call by an id the model's provider chose. Once an id has named two
// calls, neither the request nor an update under it says which one is being asked about.
import { UNRESOLVED_DISPATCH } from './permission-name'

import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'
import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'

type ToolUpdate = Extract<PreviewAgentUpdate, { kind: 'tool' }>
type Asked = { request: OpenAbPermissionRequest; knownTool?: KnownTool }

const hasFields = (input: unknown) =>
  typeof input === 'object' && input !== null && Object.keys(input).length > 0

/** One turn's calls: a request under an id that named two of them is read as an unknown tool. */
export function callsById(provider: string | undefined) {
  const calls = new Map<string, string>()
  const askedEmpty = new Set<string>()
  const repeated = new Set<string>()

  return {
    tool: ({ toolCallId, acpCall, mcpToolId, rawInput }: ToolUpdate) => {
      // Only the runtime's own updates carry `acpCall`; the ones the server adds do not.
      // A shell call is announced with its folder alone, before its command is known.
      if (provider !== 'opencode' || !acpCall || acpCall.started || !hasFields(rawInput)) return
      const call = JSON.stringify([mcpToolId ?? acpCall.callKind, rawInput])

      if ((calls.get(toolCallId) ?? call) !== call) repeated.add(toolCallId)
      calls.set(toolCallId, call)
    },
    asked: ({ request, knownTool }: Asked): Asked => {
      if (provider !== 'opencode') return { request, knownTool }
      const { toolCallId, rawInput } = request.toolCall

      // The input of the call asked about empty can arrive in time for the next request.
      if (hasFields(rawInput) && askedEmpty.has(toolCallId)) repeated.add(toolCallId)
      if (rawInput !== undefined && !hasFields(rawInput)) askedEmpty.add(toolCallId)
      if (!repeated.has(toolCallId)) return { request, knownTool }

      return {
        request: { ...request, toolCall: { ...request.toolCall, rawInput: {} } },
        knownTool: { mcpToolName: UNRESOLVED_DISPATCH },
      }
    },
  }
}
