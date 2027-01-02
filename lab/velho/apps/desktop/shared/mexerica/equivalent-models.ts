export type EquivalentModel = { runtimeId: string; model: string }
export type EquivalentModels = { enabled: boolean; models: EquivalentModel[] }
export type EquivalentModelsPatch = { enabled: boolean } | { models: EquivalentModel[] }

export type EquivalentModelsWindowApi = {
  mexericaReadEquivalentModels(teamId: string): Promise<unknown>
  mexericaSaveEquivalentModels(teamId: string, patch: EquivalentModelsPatch): Promise<unknown>
}

export const equivalentModelsPath = (teamId: string) =>
  `/teams/${encodeURIComponent(teamId)}/equivalent-models`

export async function fetchEquivalentModels(
  teamId: string,
  read: (path: string) => Promise<unknown>,
) {
  const features = await read('/agent/bots/capabilities').catch(() => null)

  if (
    typeof features !== 'object' ||
    features === null ||
    !('equivalentFallbackModels' in features) ||
    features.equivalentFallbackModels !== 1
  )
    return null

  return parseEquivalentModels(await read(equivalentModelsPath(teamId)))
}

function isModel(value: unknown): value is EquivalentModel {
  return (
    typeof value === 'object' &&
    value !== null &&
    'runtimeId' in value &&
    typeof value.runtimeId === 'string' &&
    'model' in value &&
    typeof value.model === 'string'
  )
}

export function parseEquivalentModels(value: unknown): EquivalentModels | null {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('enabled' in value) ||
    typeof value.enabled !== 'boolean' ||
    !('models' in value) ||
    !Array.isArray(value.models) ||
    !value.models.every(isModel)
  )
    return null

  return { enabled: value.enabled, models: value.models }
}
