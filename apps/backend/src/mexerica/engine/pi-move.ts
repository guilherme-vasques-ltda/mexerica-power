// An Agent on the embedded engine continues on Pi on the same computer, and comes back. The way
// there is behind a switch; the way back is not, so turning the switch off strands nobody.
import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { offeredSessionConfig } from '@/lib/claude-code-preview/session-config-catalog'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { AppError } from '@/lib/errors'
import { MEXERICA_AI_PROVIDER as PROVIDER } from '@/mexerica/pi-mexerica-ai'

import { engineDefaultModel, requireEmbedded, requireLiveTarget, unavailable } from './choice'
import { ENGINE } from './report'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'
import type { RuntimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'

export type PiMove = 'to-pi' | 'to-engine'
export type PiModels = (
  row: AgentConversation,
  runtimeId: string,
  model?: string,
) => Promise<RuntimeModelCatalog>

const PREFIX = `${PROVIDER}/`

export const piModels: PiModels = (row, runtimeId, model) =>
  runtimeModelCatalog(row.teamId ?? '', runtimeId, model, row.userId)

export function piMove(fromId: string, toId: string): PiMove | undefined {
  const from = parseLocalRuntimeId(fromId)?.provider
  const to = parseLocalRuntimeId(toId)?.provider

  if (from === ENGINE && to === 'pi') return 'to-pi'
  if (from === 'pi' && to === ENGINE) return 'to-engine'

  return undefined
}

/** The Agent's private topics still on the engine: they only answer there while the Agent does. */
export const engineTopics = (bot: AgentConversation) =>
  agentConversations()
    .find({
      teamId: bot.teamId,
      userId: bot.userId,
      botTopicOf: bot.sessionId,
      agentRuntime: ENGINE,
      runtimeId: bot.runtimeId,
      archivedAt: { $exists: false },
    })
    .toArray()

/** Its topics that left the engine with it, for the engine it goes back to. */
export const piTopics = (bot: AgentConversation, engineId: string) =>
  agentConversations()
    .find({
      teamId: bot.teamId,
      userId: bot.userId,
      botTopicOf: bot.sessionId,
      agentRuntime: 'pi',
      runtimeId: bot.runtimeId,
      'mexericaPiMove.runtimeId': engineId,
      archivedAt: { $exists: false },
    })
    .toArray()

const notOffered = () =>
  new AppError(409, 'model_not_offered', 'The destination does not offer this Agent’s model.')

const picked = (row: AgentConversation) => {
  const pick = row.claudeCodePreview ? storedPick(row.claudeCodePreview) : row.initialSessionConfig

  return pick?.model === 'default' ? { ...pick, model: undefined } : (pick ?? {})
}

function requireSameComputer(
  row: AgentConversation,
  source: RuntimeInstance | undefined,
  target: RuntimeInstance,
) {
  const from = parseLocalRuntimeId(row.runtimeId ?? '')
  const local = requireLiveTarget(target, row.userId)

  if (
    !source ||
    source.id !== row.runtimeId ||
    source.provider !== row.agentRuntime ||
    from?.userId !== row.userId ||
    from.deviceId !== local.deviceId
  )
    throw unavailable()

  return local
}

/** Only Mexerica AI is the same connection on both. A key of the person's own is not in Pi. */
function requireManaged(instance: RuntimeInstance, owner: string) {
  const engine = requireEmbedded(instance, owner)

  if (engine.kind !== 'managed')
    throw new AppError(
      409,
      'engine_key_not_in_pi',
      'This Agent uses its own key, which Pi does not have. It stays on its current engine.',
    )

  return engine
}

async function toPi(
  row: AgentConversation,
  source: RuntimeInstance,
  target: RuntimeInstance,
  models: PiModels,
) {
  if (!config.mexericaEnginePiMove) throw unavailable()
  const engine = requireManaged(source, row.userId)

  if (!target.local?.mexericaAi) throw unavailable()
  const current = picked(row).model ?? engineDefaultModel(engine)

  if (!current) throw notOffered()
  const saved = row.mexericaPiMove?.runtimeId === target.id ? row.mexericaPiMove : undefined
  const model = `${PREFIX}${current}`
  const { kept } = await offeredSessionConfig((id) => models(row, target.id, id), {
    ...saved?.config,
    model,
  })

  if (kept.model !== model) throw notOffered()

  return { config: kept, workspace: saved?.workspace }
}

function toEngine(row: AgentConversation, target: RuntimeInstance) {
  const saved = row.mexericaPiMove

  if (saved?.runtimeId !== target.id) throw unavailable()
  const engine = requireManaged(target, row.userId)
  const offered = engine.models ?? [engine.model]
  const current = picked(row).model
  // A model only Pi has cannot go back: the engine continues on the one it had.
  const model = [
    current?.startsWith(PREFIX) ? current.slice(PREFIX.length) : undefined,
    saved.config?.model ?? engineDefaultModel(engine),
  ].find((id) => id && offered.includes(id))

  if (!model) throw notOffered()

  return { config: { ...saved.config, model }, workspace: undefined }
}

/** Where the conversation goes, on which settings, and what it needs to come back. */
export async function choosePi(
  row: AgentConversation,
  source: RuntimeInstance | undefined,
  target: RuntimeInstance,
  models: PiModels,
) {
  requireSameComputer(row, source, target)
  if (!source) throw unavailable()
  const entering = target.provider === ENGINE
  const { config: next, workspace } = entering
    ? toEngine(row, target)
    : await toPi(row, source, target, models)
  const pick = picked(row)

  return {
    selection: {
      runtimeId: target.id,
      runtimeLabel: target.label,
      agentRuntime: target.provider,
    },
    config: next,
    // The engine runs in no folder: the one chosen on Pi waits here for the way back to it.
    workspace,
    back: {
      runtimeId: source.id,
      config: pick,
      ...(entering && row.workspace ? { workspace: row.workspace } : {}),
    },
  }
}
