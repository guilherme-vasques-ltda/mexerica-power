import { AppError } from '@/lib/errors'

import { readFallbackSettings } from './store'

import type { FallbackSettings } from './store'
import type { RuntimeDefaults } from '@/lib/claude-code-preview/openab-acp-session'

type Candidate = { id: string; requiredModel?: string }

export function equivalentFallbacks(
  ids: string[],
  source: { runtimeId: string; model?: string },
  settings: FallbackSettings,
): Candidate[] {
  const models = new Map(settings.models.map(({ runtimeId, model }) => [runtimeId, model]))

  if (!settings.enabled || !source.model || models.get(source.runtimeId) !== source.model)
    return ids.map((id) => ({ id }))

  return ids.flatMap((id) => {
    const model = models.get(id)

    return model ? [{ id, requiredModel: model }] : []
  })
}

export async function fallbackCandidatesForModel(
  teamId: string,
  ids: string[],
  source: { runtimeId: string; model?: string },
) {
  if (!source.model) return ids.map((id): Candidate => ({ id }))

  return equivalentFallbacks(ids, source, await readFallbackSettings(teamId))
}

export async function fallbackModelPick(
  model: string,
  saved: RuntimeDefaults,
  check: (pick: RuntimeDefaults) => Promise<{ kept: RuntimeDefaults }>,
) {
  const checked = await check({ ...saved, model }).catch(() => null)

  if (checked?.kept.model !== model)
    throw new AppError(409, 'model_not_offered', 'The selected model is not available.')

  return checked.kept
}
