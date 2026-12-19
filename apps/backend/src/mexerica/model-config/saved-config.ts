import { liveAttachment } from '@/lib/agent/db/shared'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { reportedLocalAgent } from '@/lib/claude-code-preview/local-runtime-catalog'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'

import type { AgentConversation } from '@/lib/agent/db'
import type { RuntimeDefaults } from '@/lib/claude-code-preview/openab-acp-session'
import type {
  SessionConfigOption,
  SessionConfigState,
} from '@/lib/claude-code-preview/session-config-options'

const NAMES = { model: 'Model', effort: 'Effort', fast: 'Fast' } as const

/** A saved pick with no list behind it: each setting offers just its own value. */
function pickOptions(pick: RuntimeDefaults): SessionConfigOption[] {
  return (['model', 'effort', 'fast'] as const).flatMap((kind) => {
    const value = pick[kind]

    return value && value !== 'default'
      ? [
          {
            id: kind,
            name: NAMES[kind],
            kind,
            currentValue: value,
            options: [{ value, name: value }],
          },
        ]
      : []
  })
}

/**
 * While the runtime reports no models (its computer is offline), the picker still shows what
 * this conversation runs: the list its session last reported, with the saved pick as current,
 * or the saved pick alone. It reads as offline, so nothing can be picked until it returns.
 */
export function withSavedConfig(
  conversation: Pick<AgentConversation, 'claudeCodePreview' | 'initialSessionConfig'>,
  state: SessionConfigState,
  offline = false,
): SessionConfigState {
  if (state.options.length || state.status === 'unsupported') return state
  const attachment = liveAttachment(conversation)
  const pick = attachment ? storedPick(attachment) : (conversation.initialSessionConfig ?? {})
  const reported = attachment?.sessionConfig ?? []
  const options = reported.length
    ? reported.map((option) => {
        const value = pick[option.kind]

        return value ? { ...option, currentValue: value } : option
      })
    : pickOptions(pick)

  if (!options.length) return offline ? { ...state, status: 'offline' } : state

  return { ...state, status: 'offline', options }
}

type Presence = (userId: string, deviceId: string) => Promise<{ status?: unknown } | null>

/** Whether the computer of a local runtime reports none of its agents now. */
export async function localRuntimeOffline(
  runtimeId: string | undefined,
  getPresence: Presence = (userId, deviceId) => runtimePresenceStore().get(userId, deviceId),
): Promise<boolean> {
  const ref = runtimeId ? parseLocalRuntimeId(runtimeId) : undefined

  if (!ref) return false
  const presence = await getPresence(ref.userId, ref.deviceId)

  return !reportedLocalAgent(presence?.status as Parameters<typeof reportedLocalAgent>[0], ref)
}

/**
 * The picker's view of a conversation: as read, or, while its runtime lists nothing, what it
 * last ran. A computer that went away reads offline, so the wait for its models has an end.
 */
export async function savedConfigView(
  conversation: Pick<AgentConversation, 'claudeCodePreview' | 'initialSessionConfig' | 'runtimeId'>,
  state: SessionConfigState,
): Promise<SessionConfigState> {
  if (state.options.length || state.status === 'unsupported') return state

  return withSavedConfig(conversation, state, await localRuntimeOffline(conversation.runtimeId))
}
