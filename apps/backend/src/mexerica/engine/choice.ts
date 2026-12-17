import { config } from '@/config'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { AppError } from '@/lib/errors'

import { ENGINE } from './report'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

export const unavailable = () =>
  new AppError(409, 'engine_unavailable', 'This engine is not available on this computer.')

export function requireEngineEnabled() {
  if (!config.mexericaEngineEnabled) throw unavailable()
}

export function assertBotPlacement(
  provider: string | undefined,
  id: string | undefined,
  via: string,
) {
  const local = parseLocalRuntimeId(id ?? '')

  if (provider !== ENGINE && local?.provider !== ENGINE) return

  requireEngineEnabled()
  if (provider !== ENGINE || local?.provider !== ENGINE || via !== 'new_bot') throw unavailable()
}

export function requireLiveTarget(target: RuntimeInstance, owner: string) {
  requireEngineEnabled()
  const local = target.local
  const address = parseLocalRuntimeId(target.id)

  if (
    !local ||
    !address ||
    target.kind !== 'local' ||
    target.status !== 'active' ||
    local.ownerUserId !== owner ||
    local.shared ||
    local.box ||
    !local.online ||
    local.signedIn !== true ||
    local.probeError ||
    address.userId !== owner ||
    address.provider !== target.provider ||
    address.instanceId !== local.instanceId ||
    address.deviceId !== local.deviceId
  )
    throw unavailable()

  return local
}

export function requireEmbedded(target: RuntimeInstance, owner: string) {
  const { engine } = requireLiveTarget(target, owner)

  if (target.provider !== ENGINE || engine?.origin !== 'embedded' || !engine.model || !engine.kind)
    throw unavailable()

  return engine
}

export function engineDefaultModel(engine: ReturnType<typeof requireEmbedded>) {
  const { model, models } = engine

  return models === undefined || (model && models.includes(model)) ? model : models[0]
}

export function chooseEngine(
  bot: AgentConversation,
  source: RuntimeInstance | undefined,
  target: RuntimeInstance,
) {
  if (!source) throw unavailable()
  const local = requireLiveTarget(target, bot.userId)
  const from = parseLocalRuntimeId(source.id)

  if (
    !from ||
    from.deviceId !== local.deviceId ||
    from.userId !== bot.userId ||
    source.id !== bot.runtimeId ||
    source.provider !== bot.agentRuntime ||
    from.provider !== source.provider ||
    source.local?.ownerUserId !== bot.userId ||
    source.local.instanceId !== from.instanceId
  )
    throw unavailable()

  if (source.provider === ENGINE && target.provider === ENGINE) {
    const current = requireEmbedded(source, bot.userId)
    const next = requireEmbedded(target, bot.userId)
    const model = engineDefaultModel(next)

    if (
      source.id === target.id ||
      current.vps ||
      next.vps ||
      current.kind !== 'card' ||
      next.kind !== 'card' ||
      !model ||
      current.sourceInstanceId ||
      next.sourceInstanceId
    )
      throw unavailable()

    return {
      selection: {
        runtimeId: target.id,
        runtimeLabel: target.label,
        agentRuntime: target.provider,
      },
      config: { model },
    }
  }

  const entering = target.provider === ENGINE
  const embedded = entering ? local.engine : source.local.engine
  const other = entering ? source : target

  if (
    other.provider !== 'opencode' ||
    (entering ? target : source).provider !== ENGINE ||
    embedded?.origin !== 'embedded' ||
    !embedded.kind ||
    !embedded.model ||
    !embedded.sourceInstanceId ||
    embedded.sourceInstanceId !== (other.local?.instanceId ?? 'default')
  )
    throw unavailable()

  const pick = bot.claudeCodePreview ? storedPick(bot.claudeCodePreview) : bot.initialSessionConfig
  const saved = bot.mexericaPreviousEngine
  const returning = saved?.runtimeId === target.id
  const prefix = embedded.kind === 'managed' ? 'mexerica-ai' : 'nuphos-custom'
  const externalModel = `${prefix}/${embedded.model}`

  if (
    embedded.sourceInstanceId === 'default' &&
    (embedded.kind !== 'managed' || (entering && pick?.model !== externalModel))
  )
    throw unavailable()
  if (entering && pick?.model && pick.model !== externalModel && pick.model !== embedded.model)
    throw unavailable()
  if (!entering && saved && !returning) throw unavailable()

  const selection = {
    runtimeId: target.id,
    runtimeLabel: target.label,
    agentRuntime: target.provider,
  }
  const model = entering ? embedded.model : externalModel
  const config = returning && saved.config?.model ? saved.config : { model }

  return {
    selection,
    config,
    previous: { runtimeId: source.id, ...(pick ? { config: pick } : {}) },
  }
}
