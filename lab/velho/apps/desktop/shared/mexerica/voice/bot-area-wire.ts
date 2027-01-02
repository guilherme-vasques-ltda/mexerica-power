import {
  areaObject,
  parseAreaBatch,
  parseAreaChange,
  parseAreaResults,
  parseAreaView,
  parseSavedArea,
} from './bot-voice-areas.ts'
import { parseReserveChange, parseReserveView, RESERVE_VERSION } from './voice-reserve.ts'

import type {
  Area,
  Batch,
  Change,
  ReadReserveChange,
  Result,
  Saved,
  View,
} from './bot-voice-areas.ts'

type OptionalValue<T extends { value: unknown }> = Omit<T, 'value'> &
  (
    | { value: T['value']; reserve?: ReadReserveChange }
    | { value?: undefined; reserve: ReadReserveChange }
  )
export type VersionedChange<A extends Area> = OptionalValue<Change<A>>
export type VersionedBatch<A extends Area> = OptionalValue<Batch<A>>

export const reserveAreaVersion = (area: Area, version: unknown) =>
  area === 'readAloud' && version === RESERVE_VERSION ? RESERVE_VERSION : undefined

function parseWrite<A extends Area, T extends Change<A> | Batch<A>>(
  area: A,
  input: unknown,
  version: unknown,
  parse: (area: A, input: unknown) => T | undefined,
): OptionalValue<T> | undefined {
  const fields = areaObject(input)

  if (!reserveAreaVersion(area, version)) {
    if ('reserve' in fields) return

    return parse(area, input)
  }
  const hasValue = 'value' in fields
  const hasReserve = 'reserve' in fields
  const reserve = parseReserveChange('readAloud', fields.reserve)

  if ((!hasValue && !hasReserve) || (hasReserve && reserve === undefined)) return
  const parsed = parse(area, hasValue ? fields : { ...fields, value: null })

  if (!parsed) return
  const { value, ...target } = parsed

  if (hasValue) return { ...target, value, ...(hasReserve && { reserve }) }
  if (reserve !== undefined) return { ...target, reserve }
}

export const areaChangeBody = <A extends Area>(area: A, input: unknown, version: unknown) =>
  parseWrite(area, input, version, parseAreaChange<A>)
export const areaBatchBody = <A extends Area>(area: A, input: unknown, version: unknown) =>
  parseWrite(area, input, version, parseAreaBatch<A>)

export function viewWithReserve<A extends Area>(
  area: A,
  input: unknown,
  version?: 1,
): View<A> | undefined {
  const view = parseAreaView(area, input)

  if (!view || !reserveAreaVersion(area, version)) return view
  const reserve = parseReserveView('readAloud', areaObject(input).reserve)

  return reserve === undefined ? view : { ...view, reserve }
}

export function savedWithReserve<A extends Area>(
  area: A,
  input: unknown,
  version?: 1,
): Saved<A> | undefined {
  const saved = parseSavedArea(area, input)

  if (!saved || !reserveAreaVersion(area, version)) return saved
  const fields = areaObject(input)
  const beforeReserve = parseReserveView('readAloud', fields.beforeReserve)
  const view = viewWithReserve(area, fields.view, version)

  return view && { ...saved, view, ...(beforeReserve !== undefined && { beforeReserve }) }
}

export function resultsWithReserve<A extends Area>(
  area: A,
  input: unknown,
  version?: 1,
): Map<string, Result<A>> {
  const results = parseAreaResults(area, input)
  const raw = areaObject(input).results

  if (reserveAreaVersion(area, version) && Array.isArray(raw)) {
    for (const entry of raw) {
      const { botId } = areaObject(entry)

      if (typeof botId !== 'string' || results.get(botId)?.ok !== true) continue
      const saved = savedWithReserve(area, entry, version)

      if (saved) results.set(botId, { botId, ok: true, ...saved })
    }
  }

  return results
}
