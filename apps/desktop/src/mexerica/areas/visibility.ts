import { useCallback, useMemo, useSyncExternalStore } from 'react'

import { PERSONAL_NOTES_PAGE } from '../personal-notes/contract.ts'
import { PERSONAL_PEOPLE_PAGE } from '../personal-people/contract.ts'
import { PERSONAL_TASKS_PAGE } from '../personal-tasks/contract.ts'

export type AreaKey = 'tasks' | 'people' | 'notes' | 'agenda'
export const AREA_KEYS: readonly AreaKey[] = ['tasks', 'people', 'notes', 'agenda']

/** The page each area opens, so a hidden area also closes its address. */
export const AREA_OF_PAGE: Readonly<Record<string, AreaKey>> = {
  [PERSONAL_TASKS_PAGE]: 'tasks',
  [PERSONAL_PEOPLE_PAGE]: 'people',
  [PERSONAL_NOTES_PAGE]: 'notes',
  'team.schedule': 'agenda',
}

const CHANGED = 'mexerica-areas-changed'
const storageKey = (userId: string) => `mexerica.areas.hidden.${userId}`
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const local = (): Store | undefined => globalThis.localStorage

function read(userId: string, storage = local()): string {
  if (!userId || !storage) return '[]'
  try {
    const value: unknown = JSON.parse(storage.getItem(storageKey(userId)) ?? '[]')

    return JSON.stringify(
      Array.isArray(value) ? AREA_KEYS.filter((key) => value.includes(key)) : [],
    )
  } catch {
    return '[]'
  }
}

/** The areas this person turned off on this computer. Every area is on until they do. */
export function hiddenAreas(userId: string, storage = local()): ReadonlySet<AreaKey> {
  return new Set(JSON.parse(read(userId, storage)) as AreaKey[])
}

/** Turning an area off only hides it; nothing it holds is deleted. */
export function setAreaHidden(userId: string, area: AreaKey, hidden: boolean, storage = local()) {
  if (!userId || !storage) return
  const next = new Set(hiddenAreas(userId, storage))

  if (hidden) next.add(area)
  else next.delete(area)
  if (next.size) storage.setItem(storageKey(userId), JSON.stringify([...next]))
  else storage.removeItem(storageKey(userId))
  globalThis.dispatchEvent?.(new Event(CHANGED))
}

export function useHiddenAreas(userId: string): ReadonlySet<AreaKey> {
  const subscribe = useCallback((notify: () => void) => {
    globalThis.addEventListener?.(CHANGED, notify)
    globalThis.addEventListener?.('storage', notify)

    return () => {
      globalThis.removeEventListener?.(CHANGED, notify)
      globalThis.removeEventListener?.('storage', notify)
    }
  }, [])
  const snapshot = useSyncExternalStore(subscribe, () => read(userId))

  return useMemo(() => new Set(JSON.parse(snapshot) as AreaKey[]), [snapshot])
}
