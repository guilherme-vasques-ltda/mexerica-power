import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-permission'
import type { OpenAbPermissionOutcome } from '@/lib/claude-code-preview/openab-acp-session'

export const READ_ONLY_TURN_ENV = 'MEXERICA_READ_ONLY_TURN'
export const READ_ONLY_TURN_SERVER = 'mexerica-trigger-read-only'
export const READ_ONLY_TURN_MARK = 'mexerica-readonly-turn.1'

/** Only these handlers from the built-in session and resource modules are published. */
const READ_ONLY_TOOLS = new Set([
  'list_session_resources',
  'list_recent_conversations',
  'read_conversation',
])

export const approvedReadTool = (name: string) => READ_ONLY_TOOLS.has(name)

export function readOnlyPermission(
  request: OpenAbPermissionRequest,
): Promise<OpenAbPermissionOutcome> {
  const nativeName = request.toolCall.name
  const prefix = `mcp__${READ_ONLY_TURN_SERVER}__`
  const allow = nativeName?.startsWith(prefix) && approvedReadTool(nativeName.slice(prefix.length))
  const option = request.options.find((entry) =>
    allow ? entry.kind === 'allow_once' : entry.kind === 'reject_once',
  )

  if (!allow) logEvent('info', 'agent.trigger.read_only_denied', { reason: 'runtime_tool' })

  return Promise.resolve({
    outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' },
  })
}

export function readOnlyRuntimeSupported(
  provider: string | undefined,
  init: Record<string, unknown>,
) {
  const capabilities = init.agentCapabilities as
    | {
        _meta?: Record<string, unknown>
        mcpCapabilities?: { http?: unknown }
      }
    | undefined
  const adapter = capabilities?._meta?.['dev.openab/adapterVersion']

  return (
    provider === 'claude-code' &&
    capabilities?._meta?.['dev.openab/permissionRelay'] === true &&
    capabilities.mcpCapabilities?.http === true &&
    typeof adapter === 'string' &&
    adapter.startsWith('claude-agent-acp@') &&
    adapter.split('+').includes(READ_ONLY_TURN_MARK)
  )
}

export function readOnlyRuntimeUnsupported(sessionId: string, provider: string | undefined) {
  logEvent('warn', 'agent.trigger.read_only_runtime_unsupported', {
    session_id: sessionId,
    provider,
  })

  return new AppError(
    409,
    'trigger_read_only_runtime_unsupported',
    'This trigger needs a runtime that supports isolated read-only execution.',
  )
}

export function assertReadOnlyTriggerAvailable(targetKind?: string) {
  if (targetKind === 'channel')
    throw new AppError(
      409,
      'trigger_read_only_channel_unsupported',
      'Read-only triggers require a Task target.',
    )
  if (!config.triggerReadOnlyEnabled)
    throw new AppError(
      409,
      'trigger_read_only_unavailable',
      'Read-only trigger execution is not enabled on this deployment.',
    )
}
