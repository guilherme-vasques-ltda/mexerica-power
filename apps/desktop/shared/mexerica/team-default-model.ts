// The team's default model for new Bots, as the server stores it (MEP-52: a server without the
// setting answers null, and the app then shows nothing).

export type TeamDefaultModel = { runtimeId: string; model: string }

export type ModelScope = { teamId: string; userId: string; epoch: number }
export type ModelResult<T> = ({ state: 'ready' } & T) | { state: 'denied' | 'ended' | 'failed' }
export type ModelSetting =
  ModelResult<{ admin: boolean; value: TeamDefaultModel | null }> | { state: 'unsupported' }
export type ModelCatalog = ModelResult<{
  available: boolean
  models: { value: string; name: string }[]
}>

export type TeamDefaultModelState =
  { supported: false } | { supported: true; value: TeamDefaultModel | null }

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

export function parseTeamDefaultModel(raw: unknown): TeamDefaultModelState {
  if (!raw || typeof raw !== 'object' || !('defaultModel' in raw)) return { supported: false }
  const value = (raw as { defaultModel: unknown }).defaultModel

  if (value === null) return { supported: true, value: null }
  const { runtimeId, model } = (value ?? {}) as Record<string, unknown>
  const id = text(runtimeId)
  const name = text(model)

  return { supported: true, value: id && name ? { runtimeId: id, model: name } : null }
}

/** One choice of the picker: a connection and one of its models, in one value. */
export const choiceValue = ({ runtimeId, model }: TeamDefaultModel) =>
  JSON.stringify([runtimeId, model])

export function choiceOf(value: string): TeamDefaultModel | null {
  try {
    const [runtimeId, model] = JSON.parse(value) as unknown[]

    return typeof runtimeId === 'string' && typeof model === 'string' ? { runtimeId, model } : null
  } catch {
    return null
  }
}
