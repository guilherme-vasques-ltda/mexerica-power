// Personal model combinations (MEP-3014). Only exact choices, never a provider's nearest match.
import { resolvedEffort } from '../../lib/effortStops.ts'
import { isDefaultModel } from '../../lib/modelChoices.ts'

import type {
  SessionConfigPick,
  SessionConfigOption,
  SessionConfigSelection,
  SessionConfigState,
} from '../../api/session-config-types.ts'

export type ModelPreset = { name: string; pick: SessionConfigPick & { model: string } }
export const presetKey = (userId: string, teamId: string, runtimeId: string) =>
  'mexerica.modelPresets.v1.' + JSON.stringify([userId, teamId, runtimeId])

const kinds = ['model', 'effort', 'fast'] as const
const speeds = ['on', 'off', 'ultrafast']

/** Keep local data out of a request unless every field has the exact expected shape. */
export function parsePresets(raw: string | null): ModelPreset[] {
  const rows: unknown = JSON.parse(raw ?? '[]')

  if (!Array.isArray(rows)) throw new Error('Invalid model presets')
  for (const row of rows) {
    const { name, pick } = row as ModelPreset

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 60 ||
      !pick ||
      typeof pick.model !== 'string' ||
      isDefaultModel(pick.model) ||
      Object.keys(pick).some((k) => !kinds.includes(k as keyof SessionConfigPick)) ||
      kinds.some((k) => {
        const value = pick[k]

        return (
          value !== undefined &&
          (typeof value !== 'string' || !value.trim() || value.length > (k === 'model' ? 500 : 100))
        )
      }) ||
      (pick.fast !== undefined && !speeds.includes(pick.fast))
    )
      throw new Error('Invalid model preset')
  }

  return rows as ModelPreset[]
}

export function available(pick: SessionConfigPick, state: SessionConfigState) {
  return (
    Boolean(pick.model) &&
    (state.status === 'ready' || state.status === 'dormant') &&
    kinds.every((kind) => {
      const wanted = pick[kind]

      if (!wanted) return true
      const option = state.options.find((item) => item.kind === kind)

      if (kind === 'fast' && wanted !== 'off' && option?.description?.split(' — ')[1]?.trim())
        return false

      return option?.options.some((choice) => choice.value === wanted)
    })
  )
}

function confirmedModel({ options, currentValue }: SessionConfigOption) {
  const selected = options.find((choice) => choice.value === currentValue)

  if (!selected) return
  if (!isDefaultModel(selected.value, selected.name)) return selected.value
  const target = selected.description?.trim().toLowerCase()

  if (!target) return
  const matches = options.filter(
    ({ value, name }) =>
      !isDefaultModel(value, name) &&
      (value.toLowerCase() === target || name.trim().toLowerCase() === target),
  )

  return matches.length === 1 ? matches[0].value : undefined
}

/** Save the settings actually in use, resolving a named default to its concrete value. */
export function currentPreset(state: SessionConfigState): ModelPreset['pick'] | undefined {
  const model = state.options.find((item) => item.kind === 'model')
  const current = model && confirmedModel(model)

  if (!current) return
  const effort = state.options.find((item) => item.kind === 'effort')
  const fast = state.options.find((item) => item.kind === 'fast')
  const pick: ModelPreset['pick'] = { model: current }

  if (effort) {
    pick.effort = resolvedEffort(effort.options, effort.currentValue)
    if (!pick.effort || pick.effort === 'default') return
  }
  if (fast) {
    if (!speeds.includes(fast.currentValue)) return
    pick.fast = fast.currentValue
  }

  return available(pick, state) ? pick : undefined
}

/** A session only accepts one setting at a time. Re-read ids and choices after each change,
 * stop on the first refusal and never queue a partial favorite for a later turn. */
export async function applyPreset(
  state: SessionConfigState,
  pick: SessionConfigPick,
  active: () => boolean,
  write: (selection: SessionConfigSelection) => Promise<SessionConfigState>,
) {
  if (!pick.model) return false
  for (const kind of kinds) {
    const value = pick[kind]

    if (!value) continue
    if (kind !== 'model' && !available(pick, state)) return false
    const option = state.options.find((item) => item.kind === kind)

    if (!active() || !option || !available({ model: pick.model, [kind]: value }, state))
      return false
    if (option.currentValue !== value) {
      state = await write({ configId: option.id, value })
      if (!active() || state.options.find((item) => item.kind === kind)?.currentValue !== value)
        return false
    }
  }

  return (
    available(pick, state) &&
    kinds.every(
      (kind) =>
        !pick[kind] ||
        state.options.find((item) => item.kind === kind)?.currentValue === pick[kind],
    )
  )
}
