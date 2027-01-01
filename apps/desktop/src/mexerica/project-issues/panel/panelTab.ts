// Which tab of a project's panel was open last, on this computer.
import { useState } from 'react'

export type PanelTab = 'tasks' | 'issues'

const keyOf = (projectId: string) => `mexerica.projectPanel.tab:${projectId}`

function read(projectId: string): PanelTab {
  try {
    return window.localStorage.getItem(keyOf(projectId)) === 'issues' ? 'issues' : 'tasks'
  } catch {
    return 'tasks'
  }
}

export function usePanelTab(projectId: string) {
  const [tab, setTab] = useState(() => read(projectId))

  const choose = (next: PanelTab) => {
    setTab(next)
    try {
      window.localStorage.setItem(keyOf(projectId), next)
    } catch {
      // Private browsing: the tab is only not remembered.
    }
  }

  return [tab, choose] as const
}
