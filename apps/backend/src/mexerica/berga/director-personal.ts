// A personal connection stays on its owner's computer. Only its advertised models leave it.
import { randomUUID } from 'node:crypto'

import { liveAttachment } from '@/lib/agent/db/shared'
import { resolveLocalRuntimeEndpoint } from '@/lib/claude-code-preview/local-runtime-catalog'
import { listRuntimeInstances } from '@/lib/claude-code-preview/runtime-catalog'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'

import { readTeamDefaultModel } from '../default-model/store'
import { engineDefaultModel, requireEmbedded } from '../engine/choice'
import { ENGINE } from '../engine/report'
import { ownAiAnswer } from '../own-ai-answer'
import { MAX_OUTPUT_CHARS } from '../toolless-answer'

import { completeViaMexericaAi, GatewayUnusableError } from './autopilot-gateway'
import { findBerga } from './identity'

import type { ClassifierDeps } from './autopilot-classifier'
import type { Scope } from './proposal-store'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

type Connection = { runtimeId: string; label: string; models: string[] }
type Picked = { runtimeId: string; model?: string }
type Target = Picked & { provider: typeof ENGINE | 'claude-code' }

function connection(instance: RuntimeInstance, owner: string): Connection | undefined {
  if (instance.provider !== ENGINE) return
  try {
    const card = requireEmbedded(instance, owner)
    const model = engineDefaultModel(card)

    if (!model || card.kind !== 'card' || card.profileMissing) return
    const models = [...new Set([model, ...(card.models ?? [])])].filter(
      (name) => !/(?:^|\/)(?:gemini-decision-|jev-\d|gpt-6-luna)/iu.test(name),
    )

    if (models.length) return { runtimeId: instance.id, label: instance.label, models }
  } catch {
    // Shared, offline and signed-out computers are not personal model choices.
  }
}

export async function personalModels(scope: Scope): Promise<Connection[]> {
  const instances = await listRuntimeInstances(scope.teamId, scope.userId, true)

  return instances.flatMap((row) => connection(row, scope.userId) ?? [])
}

function personalProgram(row: RuntimeInstance, owner: string) {
  const local = row.local

  if (
    row.kind === 'local' &&
    local?.ownerUserId === owner &&
    local.online &&
    local.signedIn &&
    !local.shared &&
    !local.box &&
    !local.probeError
  )
    return local
}

// Older defaults can name the OpenCode side of the same paired Desktop connection.
function pairedTarget(
  instances: RuntimeInstance[],
  owner: string,
  row: RuntimeInstance,
  model?: string,
): Target | undefined {
  const local = personalProgram(row, owner)

  if (!local?.instanceId) return
  const cards = instances.filter(
    ({ local: other }) =>
      other?.deviceId === local.deviceId && other.engine?.sourceInstanceId === local.instanceId,
  )

  if (cards.length !== 1 || !cards[0]) return
  const card = connection(cards[0], owner)
  const name = model?.replace(/^nuphos-custom\//u, '')

  if (card && name && card.models.includes(name))
    return { provider: ENGINE, runtimeId: card.runtimeId, model: name }
}

function resolvePick(
  instances: RuntimeInstance[],
  owner: string,
  pick: Picked,
  explicit: boolean,
): Target | undefined {
  const row = instances.find((item) => item.id === pick.runtimeId)

  if (!row) return
  if (!explicit && row.provider === 'opencode')
    return pairedTarget(instances, owner, row, pick.model)
  if (!explicit && row.provider === 'claude-code' && personalProgram(row, owner))
    return { ...pick, provider: 'claude-code' }
  const card = connection(row, owner)
  const model = pick.model ?? card?.models[0]

  if (model && card?.models.includes(model))
    return { runtimeId: card.runtimeId, model, provider: ENGINE }
}

async function defaultTarget(scope: Scope): Promise<Target | null> {
  const [team, berga] = await Promise.all([readTeamDefaultModel(scope.teamId), findBerga(scope)])

  if (!team && !berga?.runtimeId) return null
  const instances = await listRuntimeInstances(scope.teamId, scope.userId, true)
  const preset = team && resolvePick(instances, scope.userId, team, false)

  if (preset || !berga?.runtimeId) return preset ?? null
  const model =
    storedPick(liveAttachment(berga) ?? undefined).model ?? berga.initialSessionConfig?.model

  return resolvePick(instances, scope.userId, { runtimeId: berga.runtimeId, model }, false) ?? null
}

/** Keep both passes on the same choice. A fresh transport checks the owner on every pass. */
export function personalCompletion(
  sessionId: string = randomUUID(),
  pick?: Picked,
): ClassifierDeps['completeViaGateway'] {
  let selected: Target | null | undefined = pick ? { ...pick, provider: ENGINE } : undefined

  return async (scope, system, text, signal) => {
    const { teamId, userId } = scope

    if (selected === undefined) selected = await defaultTarget(scope)
    else if (selected) {
      const instances = await listRuntimeInstances(teamId, userId, true)
      const saved = resolvePick(instances, userId, selected, Boolean(pick))

      if (!saved || saved.provider !== selected.provider) {
        if (pick) return null
        throw new GatewayUnusableError()
      }
      selected = saved
    }
    if (!selected) return completeViaMexericaAi(scope, system, text, signal, { strict: true })
    const { provider, runtimeId, model } = selected
    const endpoint = await resolveLocalRuntimeEndpoint(teamId, runtimeId, userId, 'transport')
    const answer = await ownAiAnswer({
      provider,
      endpoint,
      system,
      text,
      model,
      scope: { teamId, sessionId },
      maxChars: MAX_OUTPUT_CHARS,
      timeoutMs: 25_000,
      signal,
    })

    if (!answer) throw new GatewayUnusableError()

    return answer
  }
}
