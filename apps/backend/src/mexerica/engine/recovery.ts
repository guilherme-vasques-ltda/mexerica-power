import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'

import { engineDefaultModel, requireEmbedded, requireLiveTarget, unavailable } from './choice'
import { ENGINE } from './report'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

// A stored offline profile is not evidence of removal. Only a live report can
// mark it missing while retaining the last known version for display.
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
    !(local.online ? local.signedIn === false : local.engine.profileMissing)
  )
    throw unavailable()
}

export function recoverEngine(
  bot: AgentConversation,
  source: RuntimeInstance | undefined,
  target: RuntimeInstance,
  catalog: RuntimeInstance[],
) {
  requireLostProfile(bot, source)
  const selection = {
    runtimeId: target.id,
    runtimeLabel: target.label,
    agentRuntime: target.provider,
  }

  if (target.provider === ENGINE) {
    const model = engineDefaultModel(requireEmbedded(target, bot.userId))

    return { selection, config: { model }, previous: undefined }
  }
  const local = requireLiveTarget(target, bot.userId)
  const saved = bot.mexericaPreviousEngine

  if (target.provider !== 'opencode') throw unavailable()
  if (saved?.runtimeId === target.id)
    return { selection, config: saved.config, previous: undefined }
  if (saved) {
    const prior = parseLocalRuntimeId(saved.runtimeId)

    const original = catalog.find((row) => row.id === saved.runtimeId)
    const signedOut =
      original?.local?.online && original.local.signedIn === false && !original.local.probeError

    if (prior?.provider !== 'opencode' || prior.userId !== bot.userId) throw unavailable()
    // Preserve the return path across outages and inconclusive probes.
    if (original?.status === 'active' && !signedOut) throw unavailable()
  }
  // An explicitly selected replacement starts with its own defaults.
  if (local.engine?.origin !== 'external') throw unavailable()

  return { selection, config: undefined, previous: undefined }
}
