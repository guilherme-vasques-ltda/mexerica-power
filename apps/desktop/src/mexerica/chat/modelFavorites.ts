// The models the person starred in the composer's picker, kept on this computer.
import { useSyncExternalStore } from 'react'

export type ModelFavorite = {
  /** The engine's rail key (`provider:codex`, `card:<runtime>`). */
  engine: string
  engineLabel: string
  value: string
  label: string
}

export const FAVORITES_KEY = 'mexerica.modelFavorites.v1'
const MAX = 50

const listeners = new Set<() => void>()
let cache: ModelFavorite[] | undefined

function valid(entry: unknown): entry is ModelFavorite {
  if (!entry || typeof entry !== 'object') return false
  const { engine, engineLabel, value, label } = entry as Partial<ModelFavorite>

  return [engine, engineLabel, value, label].every(
    (field) => typeof field === 'string' && field.length > 0 && field.length <= 200,
  )
}

/** The stored list; a damaged or foreign value reads as none. */
export function parseFavorites(raw: string | null): ModelFavorite[] {
  try {
    const parsed = JSON.parse(raw ?? '[]') as unknown

    return Array.isArray(parsed) ? parsed.filter(valid).slice(0, MAX) : []
  } catch {
    return []
  }
}

export function readFavorites(): ModelFavorite[] {
  if (cache) return cache
  try {
    cache = parseFavorites(localStorage.getItem(FAVORITES_KEY))
  } catch {
    cache = []
  }

  return cache
}

export function isFavorite(list: readonly ModelFavorite[], engine: string, value: string) {
  return list.some((entry) => entry.engine === engine && entry.value === value)
}

/** Stars a model, or unstars it when it was starred. The newest star goes last. */
export function toggleFavorite(entry: ModelFavorite): void {
  const list = readFavorites()
  const next = isFavorite(list, entry.engine, entry.value)
    ? list.filter((item) => !(item.engine === entry.engine && item.value === entry.value))
    : [...list, entry].slice(-MAX)

  cache = next
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(next))
  } catch {
    // Without storage the star lasts until the app closes.
  }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function useModelFavorites(): ModelFavorite[] {
  return useSyncExternalStore(subscribe, readFavorites, readFavorites)
}

/** Forgets what was read, so a test starts from storage again. */
export function resetFavoritesForTest(): void {
  cache = undefined
}
