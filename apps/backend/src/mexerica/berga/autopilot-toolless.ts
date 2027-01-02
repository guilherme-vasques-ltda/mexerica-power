// The tool-less guarantees of the stalled-task classifier's runtime session.
import type {
  OpenAbPermissionOutcome,
  OpenAbPermissionRequest,
} from '@/lib/claude-code-preview/openab-acp-session'

export const TOOLLESS_TURN_MARK = 'mexerica-toolless-turn.1'
export const TOOLLESS_TURN_ENV = 'MEXERICA_TOOLLESS_TURN'

/** Denies every tool permission request so the isolated classifier can never act. */
export function denyAllPermissions(
  request: OpenAbPermissionRequest,
): Promise<OpenAbPermissionOutcome> {
  const reject = request.options.find(
    (option) => option.kind === 'reject_once' || option.kind === 'reject_always',
  )

  return Promise.resolve(
    reject
      ? { outcome: { outcome: 'selected', optionId: reject.optionId } }
      : { outcome: { outcome: 'cancelled' } },
  )
}

/**
 * The runtime said, on initialize, that it runs Claude Code with this turn profile (its `mark`),
 * relays permissions and passes the session's MCP servers and metadata on to the agent.
 */
export function restrictedTurnRuntime(init: Record<string, unknown>, mark: string): boolean {
  const caps = init.agentCapabilities as
    { _meta?: Record<string, unknown>; mcpCapabilities?: { http?: unknown } } | undefined
  const adapter = caps?._meta?.['dev.openab/adapterVersion']

  return (
    caps?._meta?.['dev.openab/permissionRelay'] === true &&
    caps.mcpCapabilities?.http === true &&
    typeof adapter === 'string' &&
    adapter.startsWith('claude-agent-acp@') &&
    adapter.split('+').includes(mark)
  )
}

/** A computer's Pi said, on initialize, that it has what `mark` names and relays permissions. */
export function restrictedPiRuntime(init: Record<string, unknown>, mark: string): boolean {
  const caps = init.agentCapabilities as { _meta?: Record<string, unknown> } | undefined
  const adapter = caps?._meta?.['dev.openab/adapterVersion']

  return (
    caps?._meta?.['dev.openab/permissionRelay'] === true &&
    typeof adapter === 'string' &&
    adapter.startsWith('pi-acp@') &&
    adapter.split('+').includes(mark)
  )
}

/** Verifies the runtime relays permissions and reports the hard tool-less profile mark of Claude Code or Pi. */
export const toollessTurnRuntime = (init: Record<string, unknown>) =>
  restrictedTurnRuntime(init, TOOLLESS_TURN_MARK) ||
  // The same proof from Pi, whose tool-less session takes no server at all.
  restrictedPiRuntime(init, TOOLLESS_TURN_MARK)
