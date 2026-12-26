import { AppError } from '@/lib/errors'

import { managedDirector } from './director-cloud'
import { decisionConnections } from './director-connections'
import { availableDecisions } from './director-decision'
import { personalModels } from './director-personal'

import type { DirectorPatch, DirectorSettings } from './director-policy'
import type { Scope } from './proposal-store'

export async function directorOptions(
  scope: Scope,
  settings: DirectorSettings,
  includeChoices: boolean,
) {
  if (managedDirector())
    return { managedModels: true, models: [{ engine: 'mexerica-ai' as const }], decisionModels: [] }
  const [personal, decisions] = includeChoices
    ? await Promise.all([
        personalModels(scope).catch(() => []),
        decisionConnections(scope).catch(() => []),
      ])
    : [undefined, undefined]

  return {
    managedModels: false,
    models: settings.models,
    personalModels: personal,
    decisionModel: settings.decisionModel,
    decisionModels: availableDecisions(scope.userId),
    decisionConnection: settings.decisionConnection,
    decisionConnections: decisions,
  }
}

const unavailable = () =>
  new AppError(400, 'invalid_berga_director_settings', 'Director model unavailable.')

/** Validate live choices on write. A disconnected choice may always be cleared. */
export async function validateDirectorOptions(scope: Scope, patch: DirectorPatch, via: string) {
  const { models, decisionModel, decisionConnection } = patch
  const changesDecision = decisionModel !== undefined || decisionConnection !== undefined

  if (!models && !changesDecision) return
  if (managedDirector() || (changesDecision && via !== 'window')) throw unavailable()
  if (decisionModel && !availableDecisions(scope.userId).includes(decisionModel))
    throw unavailable()
  if (
    decisionConnection &&
    !(await decisionConnections(scope)).some((o) => o.id === decisionConnection)
  )
    throw unavailable()
  if (decisionModel) patch.decisionConnection = null
  if (decisionConnection) patch.decisionModel = null

  const personal = models?.filter((model) => model.engine === 'mexerica-engine')

  if (!personal?.length) return
  if (via !== 'window') throw unavailable()
  const offered = await personalModels(scope)

  for (const model of personal) {
    if (model.engine !== 'mexerica-engine') throw unavailable()
    const { runtimeId, model: name } = model

    if (
      !name ||
      !offered.some((option) => option.runtimeId === runtimeId && option.models.includes(name))
    )
      throw unavailable()
  }
}
