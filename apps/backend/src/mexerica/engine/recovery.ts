import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'

import { requireEmbedded, requireLiveTarget, unavailable } from './choice'
import { ENGINE } from './report'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

// The catalog retains offline installations. Only a missing profile or an explicit
// negative sign-in from its live host qualifies for owner-initiated recovery.
function requireLostProfile(bot: AgentConversation, source: RuntimeInstance | undefined) {
  const from = parseLocalRuntimeId(bot.runtimeId ?? '')

  if (bot.agentRuntime !== ENGINE || from?.provider !== ENGINE || from.userId !== bot.userId)
    throw unavailable()
  if (!source) return
  const local = source.local

  if (
    source.id !== bot.runtimeId ||
    source.provider !== ENGINE ||
    source.kind !== 'local' ||
    local?.engine?.origin !== 'embedded' ||
    local.ownerUserId !== bot.userId ||
    local.instanceId !== from.instanceId ||
    local.deviceId !== from.deviceId ||
    !local.online ||
    local.signedIn !== false
  )
    throw unavailable()
}

export function recoverEngine(
  bot: AgentConversation,
  source: RuntimeInstance | undefined,
  target: RuntimeInstance,
) {
  requireLostProfile(bot, source)
  const selection = {
    runtimeId: target.id,
    runtimeLabel: target.label,
    agentRuntime: target.provider,
  }

  if (target.provider === ENGINE) {
    const { model } = requireEmbedded(target, bot.userId)

    return { selection, config: { model }, previous: undefined }
  }
  const local = requireLiveTarget(target, bot.userId)
  const saved = bot.mexericaPreviousEngine

  if (
    target.provider !== 'opencode' ||
    (saved ? saved.runtimeId !== target.id : local.engine?.origin !== 'external')
  )
    throw unavailable()

  // Never send the removed profile's raw model to an unrelated OpenCode.
  return { selection, config: saved?.config, previous: undefined }
}
