// Whether a turn did something a second run would do twice. Only a call known to read or to search
// does not count: one that writes, sends, publishes, runs a command or cannot be told does.
import { nuphosToolName } from '@/lib/claude-code-preview/preview-agent-update'
import { callRole, fieldsOf } from '@/mexerica/run-proof/call'

import type { ToolUpdate } from '@/mexerica/run-proof/call'

const OWN_READS = /^(?:list|get|read|search|find)_|_(?:list|get|read|search|find)$/u
const READS = new Set([
  ...['grep', 'glob', 'ls', 'toolsearch', 'todowrite', 'skill'],
  ...['mexerica_docs', 'mexerica_settings_read'],
])
const READ_KINDS = new Set(['read', 'search', 'fetch'])

function onlyReads(call: ToolUpdate): boolean {
  const input = fieldsOf(call.rawInput)

  if (input.command !== undefined || input.CommandLine !== undefined) return false
  const role = callRole(call, input, [])

  if (role?.reads) return true
  const own = nuphosToolName(call.mcpToolId ?? call.acpCall?.tool)

  if (own) return OWN_READS.test(own) || READS.has(own)
  if (call.mcpToolId) return false
  const { tool, callKind = '' } = call.acpCall ?? {}

  return tool ? READS.has(tool.toLowerCase()) : READ_KINDS.has(callKind)
}

/** Follows the calls of one turn. Each update may say only part of what its call is. */
export function watchActing() {
  const calls = new Map<string, ToolUpdate>()
  const refused = new Set<string>()

  return {
    tool(update: ToolUpdate) {
      const { toolCallId, status, revealed, acpCall } = update
      const before = calls.get(toolCallId)

      // Refused before it ran; the permission bridge closes such a call without a runtime's word.
      if (acpCall?.didNotRun || (status === 'failed' && revealed && !acpCall))
        refused.add(toolCallId)
      calls.set(toolCallId, {
        ...before,
        ...update,
        title: update.title || (before?.title ?? ''),
        ...(before?.acpCall || acpCall
          ? { acpCall: { ...before?.acpCall, ...acpCall } as ToolUpdate['acpCall'] }
          : {}),
      })
    },
    acted: () => [...calls].some(([id, call]) => !refused.has(id) && !onlyReads(call)),
  }
}
