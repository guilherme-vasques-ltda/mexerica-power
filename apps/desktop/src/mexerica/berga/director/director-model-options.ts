// The chat's model picker reads a session's settings; the Director builds the same shape from the
// models an engine offers, with its effort levels kept to low, medium, high and xhigh.
import { DIRECTOR_EFFORTS } from './director-types.ts'

import type { SessionConfigOption, SessionConfigState } from '../../../api/session-config-types.ts'
import type { DirectorEffort, DirectorModel } from './director-types.ts'

export const MODEL_ID = 'model'
export const EFFORT_ID = 'effort'

/** Only the levels the Director allows: a runtime's max or ultra is never offered. */
export const directorEfforts = (): SessionConfigOption['options'] =>
  DIRECTOR_EFFORTS.map((value) => ({ value, name: value }))

/**
 * What the picker shows for one engine: its models (or none when it lists none) and the allowed
 * effort levels, with the saved choice as the current one.
 */
export function directorModelState(
  models: SessionConfigOption['options'],
  saved: { model?: string; effort?: DirectorEffort },
): SessionConfigState {
  const choices =
    saved.model && !models.some((choice) => choice.value === saved.model)
      ? [{ value: saved.model, name: saved.model }, ...models]
      : models
  const options: SessionConfigOption[] = [
    {
      id: EFFORT_ID,
      name: 'Effort',
      kind: 'effort',
      currentValue: saved.effort ?? 'medium',
      options: directorEfforts(),
    },
  ]

  if (choices.length)
    options.unshift({
      id: MODEL_ID,
      name: 'Model',
      kind: 'model',
      currentValue: saved.model ?? '',
      options: choices,
    })

  return { status: 'ready', options }
}

/** The Mexerica AI's offered models as picker choices. */
export const offeredChoices = (models: readonly string[]) =>
  models.map((value) => ({ value, name: value.replace(/^mexerica-ai\//u, '') }))

/** Moves one model up or down the fallback order. */
export function moveModel(models: DirectorModel[], index: number, by: -1 | 1): DirectorModel[] {
  const target = index + by

  if (target < 0 || target >= models.length) return models
  const next = [...models]

  ;[next[index], next[target]] = [next[target], next[index]]

  return next
}
