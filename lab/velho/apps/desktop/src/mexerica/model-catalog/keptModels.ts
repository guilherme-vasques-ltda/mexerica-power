// The retired models the person chose to keep, on this computer: their notice does not come back.
import { readLocalStorage, writeLocalStorage } from '../../app/localStorage'

const KEY = 'mexerica.keptRetiredModels'

function keptModels(): string[] {
  try {
    const saved = JSON.parse(readLocalStorage(KEY) ?? '[]') as unknown

    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export const isKept = (id: string) => keptModels().includes(id)

export const keepModel = (id: string) =>
  writeLocalStorage(KEY, JSON.stringify([...new Set([...keptModels(), id])]))
