import { useSyncExternalStore } from 'react'

import type { ServerProject } from './contract'

/** The project screen open now, if any: opened from Tasks, a project's row or a menu. */
export type OpenProject = { teamId: string; project?: ServerProject }

let current: OpenProject | null = null
const listeners = new Set<() => void>()

export function openProjectDialog(next: OpenProject | null) {
  current = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export const useOpenProjectDialog = () => useSyncExternalStore(subscribe, () => current)
